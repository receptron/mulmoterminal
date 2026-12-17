// The scheduled refresh of the development insights (#4124). It refreshes only the repos that already
// have a store — opening a repo's insights once is the opt-in — so nothing is fetched for a repo
// nobody looked at, and a user who never opens the view pays nothing.
import { MISSED_RUN_POLICIES, SCHEDULE_TYPES } from "@receptron/task-scheduler";
import type { SystemTaskDef } from "@mulmoclaude/core/scheduler";

const HOUR_MS = 3_600_000;
export const REPO_INSIGHTS_INTERVAL_HOURS = 6;

export function repoInsightsSystemTask(refresh: () => Promise<void>): SystemTaskDef {
  return {
    id: "system.repo-insights",
    name: "Repository insights refresh",
    description: "Incremental refresh of the stored per-repository development insights",
    schedule: { type: SCHEDULE_TYPES.interval, intervalMs: REPO_INSIGHTS_INTERVAL_HOURS * HOUR_MS },
    // One refresh covers every missed window: it reads everything updated since the last one.
    missedRunPolicy: MISSED_RUN_POLICIES.runOnce,
    // Not awaited: a first walk can take minutes, and the tick loop waits on `run`.
    run: async () => {
      void refresh().catch((err: unknown) => console.error("[insights] scheduled refresh failed", err));
    },
  };
}
