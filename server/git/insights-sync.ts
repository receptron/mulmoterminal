// Bringing a repository's insights store up to date (#4124). Deploys are read whole each time
// (insights-deploys.ts); workflow runs by the day, from the last settled one (insights-ci.ts).
// Issues and PRs are walked newest-updated first, and a walk stops at the first node older than the high-water mark, so a repeat sync costs
// one page.
//
// What each walk is trusted for, and nothing more:
//  - a walk that reached the END of the connection read all of it (of a connection that held still:
//    pages are not a snapshot, so one deletion and one creation during the walk can pass, until the
//    next sync's count sees the extra node and reads everything): it covers the connection when
//    the distinct nodes it read, older ones included, number what the last page counted, and those
//    nodes replace the records. Nothing stored makes up a difference.
//  - a walk that stopped at the mark relies on GitHub's ordering: every node updated since the
//    mark comes before the first older one. A count cannot check that, and nothing here claims to;
//    the count only says whether something LEFT (deleted, transferred), and then the same sync
//    reads everything. Membership is checked as well as size: a node it read that the store does
//    not hold, older ones included, shows the store is not the connection.
// A walk that fails keeps its mark. One that read everything and does not add up clears it and the
// sync reports a failure, so the next sync reads everything again.
import type { InsightsIssue, InsightsPr, InsightsStore, InsightsSyncStatus } from "../../common/repoInsights.js";
import { emptyInsightsStore } from "../../common/repoInsights.js";
import type { InsightsNode } from "./insights-parse.js";
import type { PageResult } from "./insights-fetch.js";
import type { DeploysResult } from "./insights-deploys.js";
import type { CiResult } from "./insights-ci.js";

export type PageFetcher<T> = (repo: string, after: string | null) => Promise<PageResult<T>>;

export interface InsightsSyncDeps {
  fetchIssues: PageFetcher<InsightsIssue>;
  fetchPrs: PageFetcher<InsightsPr>;
  fetchDeploys: (repo: string) => Promise<DeploysResult>;
  fetchCi: (repo: string, ci: InsightsStore["ci"], now: Date) => Promise<CiResult>;
  read: (repo: string) => Promise<InsightsStore | null>;
  /** Write `store` unless the file no longer holds `base`; false when another writer got there first. */
  commit: (store: InsightsStore, base: InsightsStore | null) => Promise<boolean>;
  now: () => Date;
}

export interface WalkResult<T> {
  /** The nodes updated at or after the mark, newest first. */
  nodes: InsightsNode<T>[];
  /** Every node the walk read, older ones included. */
  seen: InsightsNode<T>[];
  complete: boolean;
  /** The last page said there was no next one: the walk read the whole connection. */
  reachedEnd: boolean;
  /** The connection's size as the LAST page read reported it: what was created meanwhile counts. */
  totalCount: number | null;
  error: string | null;
}

// As instants, not text: the store accepts more than one ISO precision, and "…00Z" sorts after "…00.500Z".
const instant = (timestamp: string): number => Date.parse(timestamp);

/** Every node updated at or after `since` (all of them when null), newest first. */
export async function walkUpdatedSince<T>(fetch: PageFetcher<T>, repo: string, since: string | null): Promise<WalkResult<T>> {
  const nodes: InsightsNode<T>[] = [];
  const seen: InsightsNode<T>[] = [];
  const cursors = new Set<string>();
  let totalCount: number | null = null;
  const stop = (complete: boolean, reachedEnd: boolean, error: string | null): WalkResult<T> => ({ nodes, seen, totalCount, complete, reachedEnd, error });
  const step = async (after: string | null): Promise<WalkResult<T>> => {
    const result = await fetch(repo, after);
    if (!result.ok) return stop(false, false, result.error);
    totalCount = result.page.totalCount;
    const next = result.page.endCursor;
    const fresh = since === null ? result.page.nodes : result.page.nodes.filter((node) => instant(node.updatedAt) >= instant(since));
    nodes.push(...fresh);
    seen.push(...result.page.nodes);
    // Checked before either way of ending: a page served again is not evidence of anything.
    if (next !== null && cursors.has(next)) return stop(false, false, `GitHub returned the same page of ${repo} twice; the walk stopped`);
    // The end wins over the mark: a last page holding older nodes still read the whole connection.
    if (!result.page.hasNextPage) return stop(true, true, null);
    if (fresh.length < result.page.nodes.length) return stop(true, false, null);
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
 *  walk stopped at `mark`. */
export function coverage<T extends { number: number }>(stored: Record<string, T>, mark: string | null, walk: WalkResult<T>): Covered<T> | null {
  if (!walk.complete) return null;
  if (walk.reachedEnd) {
    const whole = byNumber(walk.seen);
    return countIs(whole, walk.totalCount) ? { records: whole, mark: newestUpdate(walk.seen, null) } : null;
  }
  const merged = { ...stored, ...byNumber(walk.nodes) };
  // The set returned is the set checked: its size is GitHub's, and it holds every node read.
  if (!countIs(merged, walk.totalCount)) return null;
  if (!walk.seen.every(({ record }) => Object.hasOwn(merged, String(record.number)))) return null;
  return { records: merged, mark: newestUpdate(walk.nodes, mark) };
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
    `the ${kind.label} of ${repo} read as ${String(Object.keys(byNumber(walk.seen)).length)} against GitHub's ${String(walk.totalCount)}; the next refresh reads them all again`,
});

async function syncKind<T extends { number: number }>(kind: Kind<T>, repo: string): Promise<KindOutcome<T>> {
  const walk = await walkUpdatedSince(kind.fetch, repo, kind.mark);
  const covered = coverage(kind.stored, kind.mark, walk);
  if (covered) return { ...covered, error: null };
  // Stopped at the mark and something left: only a read of everything shows what.
  if (walk.complete && !walk.reachedEnd) return syncKind({ ...kind, mark: null }, repo);
  return uncovered(kind, repo, walk);
}

/** What went wrong in a sync, first failure first; null when nothing did. */
export const syncError = (issues: KindOutcome<InsightsIssue>, prs: KindOutcome<InsightsPr>, deploys: DeploysResult, ci: CiResult): string | null =>
  issues.error ?? prs.error ?? (deploys.ok ? null : deploys.error) ?? ci.error;

// A tag can carry a date ahead of now (a Git date is the author's clock). It is kept out until a sync
// after that date, here rather than in the report: the report is cached per store and month.
const deploysThrough = (deploys: DeploysResult, now: Date): InsightsStore["deploys"] | null =>
  deploys.ok ? { ...deploys.deploys, at: deploys.deploys.at.filter((at) => Date.parse(at) <= now.getTime()) } : null;

/** The store after both kinds, the deploys and the workflow runs were read. Pure. Deploys that
 *  could not be read keep the ones read before; the runs carry what was read before a failure. */
export function storeAfter(
  store: InsightsStore,
  issues: KindOutcome<InsightsIssue>,
  prs: KindOutcome<InsightsPr>,
  deploys: DeploysResult,
  ci: CiResult,
  now: Date,
): InsightsStore {
  return {
    ...store,
    issues: issues.records,
    pullRequests: prs.records,
    issuesUpdatedThrough: issues.mark,
    prsUpdatedThrough: prs.mark,
    deploys: deploysThrough(deploys, now) ?? store.deploys,
    ci: ci.ci,
    syncedAt: syncError(issues, prs, deploys, ci) === null ? now.toISOString() : store.syncedAt,
  };
}

// A commit refused because another MulmoTerminal wrote meanwhile is redone once from what it wrote.
const ATTEMPTS = 2;

async function syncAttempt(repo: string, deps: InsightsSyncDeps, attemptsLeft: number): Promise<InsightsSyncStatus> {
  const base = await deps.read(repo);
  const store = base ?? emptyInsightsStore(repo);
  const issues = await syncKind({ label: "issues", fetch: deps.fetchIssues, stored: store.issues, mark: store.issuesUpdatedThrough }, repo);
  const prs = await syncKind({ label: "pull requests", fetch: deps.fetchPrs, stored: store.pullRequests, mark: store.prsUpdatedThrough }, repo);
  const deploys = await deps.fetchDeploys(repo);
  const now = deps.now();
  const ci = await deps.fetchCi(repo, store.ci, now);
  if (!(await deps.commit(storeAfter(store, issues, prs, deploys, ci, now), base))) {
    if (attemptsLeft > 1) return syncAttempt(repo, deps, attemptsLeft - 1);
    return { state: "failed", error: `another MulmoTerminal kept writing the insights of ${repo}; try again` };
  }
  const error = syncError(issues, prs, deploys, ci);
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
