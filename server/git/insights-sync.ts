// Bringing a repository's insights store up to date (#4124). Issues and PRs are walked newest-updated
// first, and a walk stops at the first node older than the previous complete walk's high-water mark,
// so a repeat sync costs one page. The mark moves only after a walk finishes: a walk that fails part
// way keeps what it read, leaves the mark where it was, and the next sync re-walks the gap.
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
  nodes: InsightsNode<T>[];
  complete: boolean;
  error: string | null;
}

/** Every node updated at or after `since` (all of them when null), newest first. */
export async function walkUpdatedSince<T>(fetch: PageFetcher<T>, repo: string, since: string | null): Promise<WalkResult<T>> {
  const step = async (after: string | null, seen: InsightsNode<T>[]): Promise<WalkResult<T>> => {
    const result = await fetch(repo, after);
    if (!result.ok) return { nodes: seen, complete: false, error: result.error };
    const fresh = since === null ? result.page.nodes : result.page.nodes.filter((node) => node.updatedAt >= since);
    const reachedOld = fresh.length < result.page.nodes.length;
    const nodes = [...seen, ...fresh];
    if (reachedOld || !result.page.hasNextPage || result.page.endCursor === null) return { nodes, complete: true, error: null };
    return step(result.page.endCursor, nodes);
  };
  return step(null, []);
}

const newestUpdate = <T>(nodes: readonly InsightsNode<T>[], previous: string | null): string | null =>
  nodes.reduce<string | null>((newest, node) => (newest === null || node.updatedAt > newest ? node.updatedAt : newest), previous);

const keyed = <T extends { number: number }>(existing: Record<string, T>, nodes: readonly InsightsNode<T>[]): Record<string, T> => ({
  ...existing,
  ...Object.fromEntries(nodes.map((node) => [String(node.record.number), node.record])),
});

/** The store after applying one walk of each kind. Pure. */
export function applyWalks(store: InsightsStore, issues: WalkResult<InsightsIssue>, prs: WalkResult<InsightsPr>, now: Date): InsightsStore {
  const complete = issues.complete && prs.complete;
  return {
    ...store,
    issues: keyed(store.issues, issues.nodes),
    pullRequests: keyed(store.pullRequests, prs.nodes),
    issuesUpdatedThrough: issues.complete ? newestUpdate(issues.nodes, store.issuesUpdatedThrough) : store.issuesUpdatedThrough,
    prsUpdatedThrough: prs.complete ? newestUpdate(prs.nodes, store.prsUpdatedThrough) : store.prsUpdatedThrough,
    syncedAt: complete ? now.toISOString() : store.syncedAt,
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
