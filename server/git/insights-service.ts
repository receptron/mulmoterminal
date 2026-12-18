// The process-wide insights syncer (#4124), wired to `gh` and the store on disk. The route and the
// scheduled refresh share it, so a refresh that lands while the view is syncing joins that sync.
import type { InsightsSyncStatus } from "../../common/repoInsights.js";
import { createInsightsSyncer, type InsightsSyncer } from "./insights-sync.js";
import { fetchIssuePage, fetchPrPage } from "./insights-fetch.js";
import { readDeploys } from "./insights-deploys.js";
import { readCi } from "./insights-ci.js";
import { commitInsightsStore, listInsightsStores, readInsightsStore } from "./insights-store.js";

export const insightsSyncer: InsightsSyncer = createInsightsSyncer({
  fetchIssues: fetchIssuePage,
  fetchPrs: fetchPrPage,
  fetchDeploys: (repo) => readDeploys(repo),
  fetchCi: (repo, ci, now) => readCi(repo, ci, now),
  read: (repo) => readInsightsStore(repo),
  commit: (store, base) => commitInsightsStore(store, base),
  now: () => new Date(),
});

/** Sync each repo one after another (one repo's CI read runs a few requests at once), and say which failed. Null when none did. */
export async function syncEach(repos: readonly string[], start: (repo: string) => Promise<InsightsSyncStatus>): Promise<string | null> {
  const failures = await repos.reduce<Promise<string[]>>(async (previous, repo) => {
    const failed = await previous;
    const status = await start(repo);
    return status.state === "failed" ? [...failed, `${repo}: ${status.error ?? "failed"}`] : failed;
  }, Promise.resolve([]));
  return failures.length === 0 ? null : failures.join("; ");
}

/** Refresh every repo that already has a store, and say which failed or could not be read. Rejects
 *  when the stores cannot be listed. */
export async function refreshStoredInsights(dir?: string): Promise<string | null> {
  const { repos, unreadable } = await listInsightsStores(dir);
  const failed = await syncEach(repos, (repo) => insightsSyncer.start(repo));
  const problems = [...unreadable, ...(failed === null ? [] : [failed])];
  return problems.length === 0 ? null : problems.join("; ");
}
