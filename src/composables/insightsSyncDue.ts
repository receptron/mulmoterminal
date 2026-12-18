// Whether opening a repository's insights should start a sync, or show what is stored as it is.
import type { InsightsReport, InsightsSyncStatus } from "../../common/repoInsights";

// A sync walks the repository's history through `gh`; within this long of the last one, opening
// the dashboard again (switching back to its tab) shows the stored report and Refresh is the way to read more.
export const INSIGHTS_SYNC_FRESH_MS = 10 * 60 * 1000;

export function insightsSyncDue(report: InsightsReport | null, sync: InsightsSyncStatus, now_ms: number): boolean {
  if (sync.state === "syncing") return false;
  const syncedAt_ms = report?.syncedAt ? Date.parse(report.syncedAt) : Number.NaN;
  if (Number.isNaN(syncedAt_ms)) return true;
  // A time ahead of this clock is not trusted to be recent.
  const age_ms = now_ms - syncedAt_ms;
  return age_ms < 0 || age_ms >= INSIGHTS_SYNC_FRESH_MS;
}
