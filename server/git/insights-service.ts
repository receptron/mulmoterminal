// The process-wide insights syncer (#4124), wired to `gh` and the store on disk. The route and the
// scheduled refresh share it, so a refresh that lands while the view is syncing joins that sync.
import { createInsightsSyncer, type InsightsSyncer } from "./insights-sync.js";
import { fetchIssuePage, fetchPrPage } from "./insights-fetch.js";
import { readInsightsStore, storedInsightsRepos, writeInsightsStore } from "./insights-store.js";

export const insightsSyncer: InsightsSyncer = createInsightsSyncer({
  fetchIssues: fetchIssuePage,
  fetchPrs: fetchPrPage,
  read: (repo) => readInsightsStore(repo),
  write: (store) => writeInsightsStore(store),
  now: () => new Date(),
});

/** Refresh every repo that already has a store, one after another so `gh` is not hit in parallel. */
export async function refreshStoredInsights(): Promise<void> {
  const repos = await storedInsightsRepos();
  await repos.reduce<Promise<unknown>>(async (previous, repo) => {
    await previous;
    return insightsSyncer.start(repo);
  }, Promise.resolve());
}
