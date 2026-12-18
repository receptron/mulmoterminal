// Bringing a repository's insights store up to date (#4124). Issues and PRs are walked newest-updated
// first, and a walk stops at the first node older than the high-water mark, so a repeat sync costs
// one page.
//
// The rule is stated as what COVERS a connection, and anything else does not:
//  - a walk to the end of the connection covers it when the distinct nodes it read number what the
//    last page counted. Nothing stored is used: what was read is the whole connection.
//  - a walk that stopped at the mark covers it when the stored records plus what it read number
//    that count. Stored history is trusted only here, because only a covering walk sets a mark.
//  - a full walk that counts short is followed at once by one back to its own first node, which
//    picks up whatever moved past it while it ran; the two together are judged as one walk.
// A walk that fails keeps the mark it started from. One that completes without covering clears it,
// so the next sync starts from nothing, and the sync reports it as a failure.
import type { InsightsIssue, InsightsPr, InsightsStore, InsightsSyncStatus } from "../../common/repoInsights.js";
import { emptyInsightsStore } from "../../common/repoInsights.js";
import type { InsightsNode } from "./insights-parse.js";
import type { PageResult } from "./insights-fetch.js";

export type PageFetcher<T> = (repo: string, after: string | null) => Promise<PageResult<T>>;

export interface InsightsSyncDeps {
  fetchIssues: PageFetcher<InsightsIssue>;
  fetchPrs: PageFetcher<InsightsPr>;
  read: (repo: string) => Promise<InsightsStore | null>;
  /** Write `store` unless the file no longer holds `base`; false when another writer got there first. */
  commit: (store: InsightsStore, base: InsightsStore | null) => Promise<boolean>;
  now: () => Date;
}

export interface WalkResult<T> {
  /** Newest first. */
  nodes: InsightsNode<T>[];
  complete: boolean;
  /** True when the walk stopped at a node older than its mark, false when it reached the end. */
  reachedMark: boolean;
  /** The connection's size as the LAST page read reported it: what was created meanwhile counts. */
  totalCount: number | null;
  error: string | null;
}

// As instants, not text: the store accepts more than one ISO precision, and "…00Z" sorts after "…00.500Z".
const instant = (timestamp: string): number => Date.parse(timestamp);

/** Every node updated at or after `since` (all of them when null), newest first. */
export async function walkUpdatedSince<T>(fetch: PageFetcher<T>, repo: string, since: string | null): Promise<WalkResult<T>> {
  const nodes: InsightsNode<T>[] = [];
  const cursors = new Set<string>();
  let totalCount: number | null = null;
  const stop = (complete: boolean, reachedMark: boolean, error: string | null): WalkResult<T> => ({ nodes, totalCount, complete, reachedMark, error });
  const step = async (after: string | null): Promise<WalkResult<T>> => {
    const result = await fetch(repo, after);
    if (!result.ok) return stop(false, false, result.error);
    totalCount = result.page.totalCount;
    const next = result.page.endCursor;
    const fresh = since === null ? result.page.nodes : result.page.nodes.filter((node) => instant(node.updatedAt) >= instant(since));
    nodes.push(...fresh);
    // Checked before either way of ending: a page served again is not evidence of anything.
    if (next !== null && cursors.has(next)) return stop(false, false, `GitHub returned the same page of ${repo} twice; the walk stopped`);
    if (fresh.length < result.page.nodes.length) return stop(true, true, null);
    if (!result.page.hasNextPage) return stop(true, false, null);
    if (next === null) return stop(false, false, `GitHub gave no cursor for the next page of ${repo}`);
    cursors.add(next);
    return step(next);
  };
  return step(null);
}

const newestUpdate = <T>(nodes: readonly InsightsNode<T>[], previous: string | null): string | null =>
  nodes.reduce<string | null>((newest, node) => (newest === null || instant(node.updatedAt) > instant(newest) ? node.updatedAt : newest), previous);

// Reversed so the FIRST occurrence wins: the walk is newest first, and an item that moved while
// the pages were read can appear twice, the later copy being the older one.
const byNumber = <T extends { number: number }>(nodes: readonly InsightsNode<T>[]): Record<string, T> =>
  Object.fromEntries([...nodes].reverse().map((node) => [String(node.record.number), node.record]));

const countIs = (records: Record<string, unknown>, totalCount: number | null): boolean => totalCount !== null && Object.keys(records).length === totalCount;

export interface Covered<T> {
  records: Record<string, T>;
  mark: string | null;
}

/** What a complete walk covers, or null when it covers nothing. Pure. `stored` is used only when the
 *  walk stopped at `mark`, which only a covering walk can have set. */
export function coverage<T extends { number: number }>(stored: Record<string, T>, mark: string | null, walk: WalkResult<T>): Covered<T> | null {
  if (!walk.complete) return null;
  if (walk.reachedMark) {
    const merged = { ...stored, ...byNumber(walk.nodes) };
    return countIs(merged, walk.totalCount) ? { records: merged, mark: newestUpdate(walk.nodes, mark) } : null;
  }
  const whole = byNumber(walk.nodes);
  return countIs(whole, walk.totalCount) ? { records: whole, mark: newestUpdate(walk.nodes, null) } : null;
}

/** A full walk and the walk back to its first node, judged as one: the catch-up's copies are newer. Pure. */
export function joinCatchUp<T>(full: WalkResult<T>, catchUp: WalkResult<T>): WalkResult<T> {
  return { ...catchUp, nodes: [...catchUp.nodes, ...full.nodes], reachedMark: false };
}

export interface KindOutcome<T> extends Covered<T> {
  error: string | null;
}

interface Kind<T> {
  label: string;
  fetch: PageFetcher<T>;
  stored: Record<string, T>;
  mark: string | null;
}

const uncovered = <T extends { number: number }>(kind: Kind<T>, repo: string, walk: WalkResult<T>): KindOutcome<T> => ({
  records: { ...kind.stored, ...byNumber(walk.nodes) },
  mark: walk.complete ? null : kind.mark,
  error:
    walk.error ??
    `the ${kind.label} of ${repo} read as ${String(Object.keys(byNumber(walk.nodes)).length)} against GitHub's ${String(walk.totalCount)}; the next refresh reads them all again`,
});

async function syncFull<T extends { number: number }>(kind: Kind<T>, repo: string): Promise<KindOutcome<T>> {
  const full = await walkUpdatedSince(kind.fetch, repo, null);
  const whole = coverage(kind.stored, null, full);
  if (whole) return { ...whole, error: null };
  const head = full.nodes[0]?.updatedAt ?? null;
  if (!full.complete || head === null) return uncovered({ ...kind, mark: null }, repo, full);
  const joined = joinCatchUp(full, await walkUpdatedSince(kind.fetch, repo, head));
  const covered = coverage(kind.stored, null, joined);
  return covered ? { ...covered, error: null } : uncovered({ ...kind, mark: null }, repo, joined);
}

async function syncKind<T extends { number: number }>(kind: Kind<T>, repo: string): Promise<KindOutcome<T>> {
  if (kind.mark === null) return syncFull(kind, repo);
  const walk = await walkUpdatedSince(kind.fetch, repo, kind.mark);
  if (!walk.complete) return uncovered(kind, repo, walk);
  const covered = coverage(kind.stored, kind.mark, walk);
  // Not covering from the mark means something left (deleted, transferred): only a full read shows what.
  return covered ? { ...covered, error: null } : syncFull(kind, repo);
}

/** The store after both kinds were synced. Pure. */
export function storeAfter(store: InsightsStore, issues: KindOutcome<InsightsIssue>, prs: KindOutcome<InsightsPr>, now: Date): InsightsStore {
  return {
    ...store,
    issues: issues.records,
    pullRequests: prs.records,
    issuesUpdatedThrough: issues.mark,
    prsUpdatedThrough: prs.mark,
    syncedAt: issues.error === null && prs.error === null ? now.toISOString() : store.syncedAt,
  };
}

// A commit refused because another MulmoTerminal wrote meanwhile is redone once from what it wrote.
const ATTEMPTS = 2;

async function syncAttempt(repo: string, deps: InsightsSyncDeps, attemptsLeft: number): Promise<InsightsSyncStatus> {
  const base = await deps.read(repo);
  const store = base ?? emptyInsightsStore(repo);
  const issues = await syncKind({ label: "issues", fetch: deps.fetchIssues, stored: store.issues, mark: store.issuesUpdatedThrough }, repo);
  const prs = await syncKind({ label: "pull requests", fetch: deps.fetchPrs, stored: store.pullRequests, mark: store.prsUpdatedThrough }, repo);
  if (!(await deps.commit(storeAfter(store, issues, prs, deps.now()), base))) {
    if (attemptsLeft > 1) return syncAttempt(repo, deps, attemptsLeft - 1);
    return { state: "failed", error: `another MulmoTerminal kept writing the insights of ${repo}; try again` };
  }
  const error = issues.error ?? prs.error;
  return error === null ? { state: "idle", error: null } : { state: "failed", error };
}

export const syncInsights = (repo: string, deps: InsightsSyncDeps): Promise<InsightsSyncStatus> => syncAttempt(repo, deps, ATTEMPTS);

export interface InsightsSyncer {
  /** Start a sync, or join the one already running for this repo. Never rejects. */
  start: (repo: string) => Promise<InsightsSyncStatus>;
  status: (repo: string) => InsightsSyncStatus;
}

const IDLE: InsightsSyncStatus = { state: "idle", error: null };

async function syncNeverRejecting(repo: string, deps: InsightsSyncDeps): Promise<InsightsSyncStatus> {
  try {
    return await syncInsights(repo, deps);
  } catch (err) {
    return { state: "failed", error: `insights sync of ${repo} failed: ${String(err)}` };
  }
}

/** One sync per repo at a time; a second request while one runs joins it. Status is kept per repo. */
export function createInsightsSyncer(deps: InsightsSyncDeps): InsightsSyncer {
  const running = new Map<string, Promise<InsightsSyncStatus>>();
  const last = new Map<string, InsightsSyncStatus>();
  const key = (repo: string): string => repo.toLowerCase();
  const settle = async (repo: string): Promise<InsightsSyncStatus> => {
    const status = await syncNeverRejecting(repo, deps);
    last.set(key(repo), status);
    running.delete(key(repo));
    return status;
  };
  const start = (repo: string): Promise<InsightsSyncStatus> => {
    const inFlight = running.get(key(repo));
    if (inFlight) return inFlight;
    const started = settle(repo);
    running.set(key(repo), started);
    return started;
  };
  return {
    start,
    status: (repo) => (running.has(key(repo)) ? { state: "syncing", error: null } : (last.get(key(repo)) ?? IDLE)),
  };
}
