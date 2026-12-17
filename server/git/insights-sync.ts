// Bringing a repository's insights store up to date (#4124). Issues and PRs are walked newest-updated
// first, and a walk stops at the first node older than the previous complete walk's high-water mark,
// so a repeat sync costs one page. The mark moves only after a walk finishes: a walk that fails part
// way keeps what it read, leaves the mark where it was, and the next sync re-walks the gap.
//
// An incremental walk cannot see an issue that was deleted or transferred away, so after one the
// stored count is checked against GitHub's: when they differ the mark is dropped and the next sync
// walks everything, which replaces the records rather than adding to them.
import type { InsightsIssue, InsightsPr, InsightsStore, InsightsSyncStatus } from "../../common/repoInsights.js";
import { emptyInsightsStore } from "../../common/repoInsights.js";
import type { InsightsNode } from "./insights-parse.js";
import type { PageResult } from "./insights-fetch.js";

export type PageFetcher<T> = (repo: string, after: string | null) => Promise<PageResult<T>>;

export interface InsightsSyncDeps {
  fetchIssues: PageFetcher<InsightsIssue>;
  fetchPrs: PageFetcher<InsightsPr>;
  read: (repo: string) => Promise<InsightsStore | null>;
  write: (store: InsightsStore) => Promise<void>;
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
  let totalCount: number | null = null;
  const step = async (after: string | null): Promise<WalkResult<T>> => {
    const result = await fetch(repo, after);
    if (!result.ok) return { nodes, full, totalCount, complete: false, error: result.error };
    totalCount ??= result.page.totalCount;
    const fresh = since === null ? result.page.nodes : result.page.nodes.filter((node) => node.updatedAt >= since);
    nodes.push(...fresh);
    const reachedOld = fresh.length < result.page.nodes.length;
    if (reachedOld || !result.page.hasNextPage || result.page.endCursor === null) return { nodes, full, totalCount, complete: true, error: null };
    return step(result.page.endCursor);
  };
  return step(null);
}

const newestUpdate = <T>(nodes: readonly InsightsNode<T>[], previous: string | null): string | null =>
  nodes.reduce<string | null>((newest, node) => (newest === null || node.updatedAt > newest ? node.updatedAt : newest), previous);

// Reversed so the FIRST occurrence wins: the walk is newest first, and an item that moved while
// the pages were read can appear twice, the later copy being the older one.
const byNumber = <T extends { number: number }>(nodes: readonly InsightsNode<T>[]): Record<string, T> =>
  Object.fromEntries([...nodes].reverse().map((node) => [String(node.record.number), node.record]));

interface Applied<T> {
  records: Record<string, T>;
  mark: string | null;
}

/** One kind's records and high-water mark after a walk. Pure. */
export function applyWalk<T extends { number: number }>(records: Record<string, T>, mark: string | null, walk: WalkResult<T>): Applied<T> {
  if (walk.full && walk.complete) return { records: byNumber(walk.nodes), mark: newestUpdate(walk.nodes, null) };
  const merged = { ...records, ...byNumber(walk.nodes) };
  if (!walk.complete) return { records: merged, mark };
  const drifted = walk.totalCount !== null && Object.keys(merged).length !== walk.totalCount;
  return { records: merged, mark: drifted ? null : newestUpdate(walk.nodes, mark) };
}

/** The store after applying one walk of each kind. Pure. */
export function applyWalks(store: InsightsStore, issues: WalkResult<InsightsIssue>, prs: WalkResult<InsightsPr>, now: Date): InsightsStore {
  const appliedIssues = applyWalk(store.issues, store.issuesUpdatedThrough, issues);
  const appliedPrs = applyWalk(store.pullRequests, store.prsUpdatedThrough, prs);
  return {
    ...store,
    issues: appliedIssues.records,
    pullRequests: appliedPrs.records,
    issuesUpdatedThrough: appliedIssues.mark,
    prsUpdatedThrough: appliedPrs.mark,
    syncedAt: issues.complete && prs.complete ? now.toISOString() : store.syncedAt,
  };
}

export async function syncInsights(repo: string, deps: InsightsSyncDeps): Promise<InsightsSyncStatus> {
  const store = (await deps.read(repo)) ?? emptyInsightsStore(repo);
  const issues = await walkUpdatedSince(deps.fetchIssues, repo, store.issuesUpdatedThrough);
  const prs = await walkUpdatedSince(deps.fetchPrs, repo, store.prsUpdatedThrough);
  await deps.write(applyWalks(store, issues, prs, deps.now()));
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
