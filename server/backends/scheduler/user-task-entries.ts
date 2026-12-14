// Which entries of tasks.json are user tasks this host can run, and what each one says now.
import { SCHEDULE_TYPES } from "@receptron/task-scheduler";
import type { TaskSchedule } from "@mulmoclaude/core/scheduler";
import { isRecord } from "../../../common/isRecord.js";

export interface RegisterableUserTask {
  id: string;
  name: string;
  prompt: string;
  schedule: TaskSchedule;
}

/** Told why an entry was dropped; `id` is absent when the entry has none to name. */
export type SkipReport = (message: string, id?: string) => void;

function allDigits(value: string): boolean {
  if (value.length === 0) return false;
  for (const char of value) {
    if (char < "0" || char > "9") return false;
  }
  return true;
}

// Validate "HH:MM" with string ops (no regex — lint bans backtracking-prone patterns).
function isValidDailyTime(value: string): boolean {
  const parts = value.split(":");
  if (parts.length !== 2) return false;
  const [hourStr, minStr] = parts;
  if (hourStr === undefined || minStr === undefined) return false; // unreachable: length checked above
  if (hourStr.length !== 2 || minStr.length !== 2 || !allDigits(hourStr) || !allDigits(minStr)) return false;
  return Number(hourStr) <= 23 && Number(minStr) <= 59;
}

function isValidSchedule(value: unknown): value is TaskSchedule {
  if (!isRecord(value)) return false;
  if (value.type === SCHEDULE_TYPES.interval) return typeof value.intervalMs === "number" && Number.isFinite(value.intervalMs) && value.intervalMs > 0;
  if (value.type === SCHEDULE_TYPES.daily) return typeof value.time === "string" && isValidDailyTime(value.time);
  return false;
}

type EntryVerdict = { task: RegisterableUserTask } | { skipped: string; id?: string } | { disabled: true };

function judgeEntry(entry: unknown): EntryVerdict {
  if (!isRecord(entry)) return { skipped: "skipping task: not an object" };
  // Only an explicit `false` disables: a hand-authored task without the flag still runs.
  if (entry.enabled === false) return { disabled: true };
  const { id, name, prompt, schedule } = entry;
  if (typeof id !== "string" || id.length === 0) return { skipped: "skipping task: missing id" };
  if (typeof prompt !== "string" || prompt.trim().length === 0) return { skipped: "skipping task: empty prompt", id };
  if (!isValidSchedule(schedule)) return { skipped: "skipping task: invalid schedule", id };
  return { task: { id, name: typeof name === "string" ? name : id, prompt: prompt.trim(), schedule } };
}

/** The entries a host registers, in file order. Takes `unknown[]` because the array comes straight
 *  from JSON.parse — a bad element (`null`, a primitive) is skipped, not thrown on. A repeated id
 *  keeps its first registerable entry: the task manager throws on a second registration, which
 *  would stop the whole scheduler. */
export function registerableUserTasks(tasks: readonly unknown[], report: SkipReport): RegisterableUserTask[] {
  const taken = new Set<string>();
  const registerable: RegisterableUserTask[] = [];
  tasks.forEach((entry) => {
    const verdict = judgeEntry(entry);
    if ("skipped" in verdict) report(verdict.skipped, verdict.id);
    if (!("task" in verdict)) return;
    if (taken.has(verdict.task.id)) {
      report("skipping task: duplicate id — keeping the first enabled, valid entry with this id", verdict.task.id);
      return;
    }
    taken.add(verdict.task.id);
    registerable.push(verdict.task);
  });
  return registerable;
}

const sameSchedule = (left: TaskSchedule, right: TaskSchedule): boolean => JSON.stringify(scheduleKey(left)) === JSON.stringify(scheduleKey(right));
const scheduleKey = (schedule: TaskSchedule): [string, string | number] =>
  schedule.type === SCHEDULE_TYPES.daily ? [schedule.type, schedule.time] : [schedule.type, schedule.intervalMs];

/** The task `id` as the file states it now, or null when it is gone, disabled or on another
 *  schedule — a registration made at boot cannot run for a schedule it was not registered under. */
export function currentUserTask(tasks: readonly unknown[], id: string, schedule: TaskSchedule): RegisterableUserTask | null {
  const current = registerableUserTasks(tasks, () => undefined).find((task) => task.id === id);
  return current && sameSchedule(current.schedule, schedule) ? current : null;
}
