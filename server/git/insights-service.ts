// The process-wide insights syncer (#4124), wired to `gh` and the store on disk. The route and the
// scheduled refresh share it, so a refresh that lands while the view is syncing joins that sync.
import type { InsightsSyncStatus } from "../../common/repoInsights.js";
import { createInsightsSyncer, type InsightsSyncer } from "./insights-sync.js";
import { fetchIssuePage, fetchPrPage } from "./insights-fetch.js";
import { commitInsightsStore, readInsightsStore, storedInsightsRepos } from "./insights-store.js";

export const insightsSyncer: InsightsSyncer = createInsightsSyncer({
  fetchIssues: fetchIssuePage,
  fetchPrs: fetchPrPage,
  read: (repo) => readInsightsStore(repo),
  commit: (store, base) => commitInsightsStore(store, base),
  now: () => new Date(),
});

/** Sync each repo one after another, so `gh` is not hit in parallel, and say which failed. Null when none did. */
export async function syncEach(repos: readonly string[], start: (repo: string) => Promise<InsightsSyncStatus>): Promise<string | null> {
  const failures = await repos.reduce<Promise<string[]>>(async (previous, repo) => {
    const failed = await previous;
    const status = await start(repo);
    return status.state === "failed" ? [...failed, `${repo}: ${status.error ?? "failed"}`] : failed;
  }, Promise.resolve([]));
  return failures.length === 0 ? null : failures.join("; ");
}

/** Refresh every repo that already has a store. Rejects when the stores cannot be listed. */
export const refreshStoredInsights = async (dir?: string): Promise<string | null> =>
  syncEach(await storedInsightsRepos(dir), (repo) => insightsSyncer.start(repo));
