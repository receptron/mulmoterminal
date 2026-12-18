// Bringing a repository's insights store up to date (#4124). Issues and PRs are walked newest-updated
// first, and a walk stops at the first node older than the previous walk's high-water mark, so a
// repeat sync costs one page.
//
// What counts as a COMPLETE walk is stated as the one shape allowed, and anything else is
// incomplete: every page parsed whole (insights-parse.ts), each cursor new, and the walk ending at
// a page with no next one or at a node older than the mark. A complete walk is CONSISTENT when the
// records it leaves number what GitHub's first page counted. Only an inconsistent walk is followed
// by another: an incremental one walks everything (an issue was deleted or transferred away), a
// full one walks what changed while it ran. The mark moves only after a complete walk, and the
// sync time only when both kinds end consistent.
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
  /** True when the walk started from nothing, so `nodes` is the whole connection. */
  full: boolean;
  complete: boolean;
  /** The connection's size as the first page reported it; null when no page arrived. */
  totalCount: number | null;
  error: string | null;
}

/** Every node updated at or after `since` (all of them when null), newest first. */
export async function walkUpdatedSince<T>(fetch: PageFetcher<T>, repo: string, since: string | null): Promise<WalkResult<T>> {
  const nodes: InsightsNode<T>[] = [];
  const full = since === null;
  const cursors = new Set<string>();
  let totalCount: number | null = null;
  const stop = (complete: boolean, error: string | null): WalkResult<T> => ({ nodes, full, totalCount, complete, error });
  const step = async (after: string | null): Promise<WalkResult<T>> => {
    const result = await fetch(repo, after);
    if (!result.ok) return stop(false, result.error);
    totalCount ??= result.page.totalCount;
    const fresh = since === null ? result.page.nodes : result.page.nodes.filter((node) => node.updatedAt >= since);
    nodes.push(...fresh);
    if (fresh.length < result.page.nodes.length || !result.page.hasNextPage) return stop(true, null);
    const next = result.page.endCursor;
    if (next === null || cursors.has(next)) return stop(false, `GitHub returned the same page of ${repo} twice; the walk stopped`);
    cursors.add(next);
    return step(next);
  };
  return step(null);
}

const newestUpdate = <T>(nodes: readonly InsightsNode<T>[], previous: string | null): string | null =>
  nodes.reduce<string | null>((newest, node) => (newest === null || node.updatedAt > newest ? node.updatedAt : newest), previous);

// Reversed so the FIRST occurrence wins: the walk is newest first, and an item that moved while
// the pages were read can appear twice, the later copy being the older one.
const byNumber = <T extends { number: number }>(nodes: readonly InsightsNode<T>[]): Record<string, T> =>
  Object.fromEntries([...nodes].reverse().map((node) => [String(node.record.number), node.record]));

export interface Applied<T> {
  records: Record<string, T>;
  mark: string | null;
  consistent: boolean;
}

const countsMatch = (records: Record<string, unknown>, walk: WalkResult<unknown>): boolean =>
  walk.totalCount !== null && Object.keys(records).length === walk.totalCount;

/** One kind's records and high-water mark after a walk. Pure. */
export function applyWalk<T extends { number: number }>(records: Record<string, T>, mark: string | null, walk: WalkResult<T>): Applied<T> {
  const fetched = byNumber(walk.nodes);
  const merged = { ...records, ...fetched };
  if (!walk.complete) return { records: merged, mark, consistent: false };
  // A full walk that counts what GitHub counts is the whole connection, so it replaces: that is how
  // a deleted issue leaves. One that does not is kept beside what was stored, never instead of it.
  if (walk.full) {
    const whole = countsMatch(fetched, walk);
    return { records: whole ? fetched : merged, mark: newestUpdate(walk.nodes, null), consistent: whole };
  }
  const consistent = countsMatch(merged, walk);
  return { records: merged, mark: consistent ? newestUpdate(walk.nodes, mark) : null, consistent };
}

// An inconsistent incremental walk is followed by a full one, and an inconsistent full one by an
// incremental one over what changed while it ran; a third disagreement waits for the next sync.
const WALKS_PER_KIND = 3;

interface Reconciled<T> extends Applied<T> {
  error: string | null;
}

async function reconcile<T extends { number: number }>(fetch: PageFetcher<T>, repo: string, current: Applied<T>, walksLeft: number): Promise<Reconciled<T>> {
  const walk = await walkUpdatedSince(fetch, repo, current.mark);
  const applied = applyWalk(current.records, current.mark, walk);
  if (walk.error !== null || applied.consistent || walksLeft <= 1) return { ...applied, error: walk.error };
  return reconcile(fetch, repo, applied, walksLeft - 1);
}

/** The store after both kinds were reconciled. Pure. */
export function storeAfter(store: InsightsStore, issues: Applied<InsightsIssue>, prs: Applied<InsightsPr>, now: Date): InsightsStore {
  return {
    ...store,
    issues: issues.records,
    pullRequests: prs.records,
    issuesUpdatedThrough: issues.mark,
    prsUpdatedThrough: prs.mark,
    syncedAt: issues.consistent && prs.consistent ? now.toISOString() : store.syncedAt,
  };
}

export async function syncInsights(repo: string, deps: InsightsSyncDeps): Promise<InsightsSyncStatus> {
  const base = await deps.read(repo);
  const store = base ?? emptyInsightsStore(repo);
  const issues = await reconcile(deps.fetchIssues, repo, { records: store.issues, mark: store.issuesUpdatedThrough, consistent: false }, WALKS_PER_KIND);
  const prs = await reconcile(deps.fetchPrs, repo, { records: store.pullRequests, mark: store.prsUpdatedThrough, consistent: false }, WALKS_PER_KIND);
  // A false commit means another MulmoTerminal synced this repo meanwhile; its file stands.
  await deps.commit(storeAfter(store, issues, prs, deps.now()), base);
  const error = issues.error ?? prs.error;
  return error === null ? { state: "idle", error: null } : { state: "failed", error };
}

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
