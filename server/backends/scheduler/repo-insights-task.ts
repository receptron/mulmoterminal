// The scheduled refresh of the development insights (#4124). It refreshes only the repos that already
// have a store — opening a repo's insights once is the opt-in — so nothing is fetched for a repo
// nobody looked at, and a user who never opens the view pays nothing.
import { MISSED_RUN_POLICIES, SCHEDULE_TYPES } from "@receptron/task-scheduler";
import type { SystemTaskDef } from "@mulmoclaude/core/scheduler";
import { runDetachedSystemWork } from "./scheduled-run.js";
import { REPO_INSIGHTS_TASK_ID } from "../../../common/schedulerTasks.js";

const HOUR_MS = 3_600_000;
export const REPO_INSIGHTS_INTERVAL_HOURS = 6;

/** `refresh` resolves with what failed, or null when every repo was brought up to date. */
export function repoInsightsSystemTask(refresh: () => Promise<string | null>): SystemTaskDef {
  const task: SystemTaskDef = {
    id: REPO_INSIGHTS_TASK_ID,
    name: "Repository insights refresh",
    description: "Incremental refresh of the stored per-repository development insights",
    schedule: { type: SCHEDULE_TYPES.interval, intervalMs: REPO_INSIGHTS_INTERVAL_HOURS * HOUR_MS },
    // One refresh covers every missed window: it reads everything updated since the last one.
    missedRunPolicy: MISSED_RUN_POLICIES.runOnce,
    // A first walk can take minutes, so the run returns at once and a failure is filed when it ends.
    run: async () => runDetachedSystemWork(task, refresh),
  };
  return task;
}
