// How the Automations screen orders and labels scheduler tasks (#4014). Pure: the screen reads the
// API and hands the list here.
import { nextWindowAfter, type TaskSchedule } from "@receptron/task-scheduler";
import {
  REPO_INSIGHTS_TASK_ID,
  type SchedulerRunResult,
  type SchedulerSchedule,
  type SchedulerTask,
  type SchedulerTaskState,
} from "../../common/schedulerTasks";

export type TaskKind = "user" | "skill" | "feed" | "calendar" | "worklog" | "insights" | "system";

// Core builds these ids (`feedRefreshTaskDef`, `googleCalendarSyncTaskDef`, `worklogSystemTask`).
// A system id this does not know still lists, as plain "system".
const FEED_REFRESH_PREFIX = "system:feed-refresh:";
const SYSTEM_KIND_BY_ID: Readonly<Record<string, TaskKind>> = {
  "system:google-calendar-sync": "calendar",
  "system.worklog": "worklog",
  [REPO_INSIGHTS_TASK_ID]: "insights",
};

/** A task whose run returns once its work is started, so a later failure is filed as a record of its own. */
export const runsDetached = (task: SchedulerTask): boolean => {
  const kind = taskKind(task);
  return kind === "worklog" || kind === "insights";
};

export function taskKind(task: SchedulerTask): TaskKind {
  if (task.origin !== "system") return task.origin;
  if (task.id.startsWith(FEED_REFRESH_PREFIX)) return "feed";
  return SYSTEM_KIND_BY_ID[task.id] ?? "system";
}

/** The directory a feed refresh is for, as its id names it. */
export const feedRefreshRoot = (task: SchedulerTask): string => task.id.slice(FEED_REFRESH_PREFIX.length);

/** A task that is on and whose last run did not succeed, or that has failed in a row. A task that
 *  has never run is not failing: a daily task registered an hour ago has simply not come due. */
export function isFailing(task: SchedulerTask): boolean {
  if (!task.enabled || task.state === null) return false;
  return task.state.lastRunResult === "error" || task.state.consecutiveFailures > 0;
}

export interface LastRun {
  at: string;
  result: SchedulerRunResult;
}

/** The task's last run, or null when it has none. A first boot files `lastRunAt` with no result —
 *  the mark that keeps catch-up from firing for windows before the task existed — and that is not
 *  a run. */
export function lastRun(state: SchedulerTaskState | null): LastRun | null {
  if (state === null || state.lastRunAt === null || state.lastRunResult === null) return null;
  return { at: state.lastRunAt, result: state.lastRunResult };
}

// The largest instant a Date can hold.
const MAX_DATE_MS = 8.64e15;

/** When a task runs next, as the engine will compute it: the first window of its CURRENT schedule after
 *  `nowMs` (`nextWindowAfter`, as core calls it). The saved `nextScheduledAt` is not
 *  read at all — it outlives a schedule edit and a server that was down, and patching each way it
 *  goes stale was a list with no last case. A task switched off, refused by the scheduler, or
 *  without a readable schedule gets none. A user task's schedule is the file's, which the scheduler
 *  picks up on restart — the intro says so; the route exposes no registered definition to check. */
export function nextRun(task: SchedulerTask, nowMs: number): string | null {
  if (!task.enabled || wontRun(task) || task.schedule === null) return null;
  if (describeSchedule(task.schedule).type === "unknown") return null;
  const engineSchedule: TaskSchedule =
    task.schedule.type === "interval"
      ? { type: "interval", intervalSec: task.schedule.intervalMs / MS_PER_SECOND }
      : { type: "daily", time: task.schedule.time };
  // Core asks from one millisecond past now, so a read exactly on a window shows the following one,
  // and answers a window beyond the Date range with no time rather than throwing.
  const windowMs = nextWindowAfter(engineSchedule, nowMs + 1);
  return windowMs === null || !Number.isFinite(windowMs) || Math.abs(windowMs) > MAX_DATE_MS ? null : new Date(windowMs).toISOString();
}

export interface TaskEntry {
  type: "task";
  /** Stable across refreshes and unique on the page: the origin and id, plus which occurrence of that
   *  pair it is in the server's order — tasks.json can hold a disabled copy beside an enabled one. */
  key: string;
  task: SchedulerTask;
  failing: boolean;
}

/** Every feed refresh as one row: there is one per saved directory, which is dozens. */
export interface FeedGroupEntry {
  type: "feedGroup";
  key: string;
  tasks: SchedulerTask[];
  failingCount: number;
  lastRunAt: string | null;
  nextScheduledAt: string | null;
}

export type AutomationEntry = TaskEntry | FeedGroupEntry;

const KIND_ORDER: readonly TaskKind[] = ["user", "skill", "calendar", "worklog", "insights", "system", "feed"];

const isoMax = (values: (string | null)[]): string | null =>
  values.reduce<string | null>((latest, value) => (value !== null && (latest === null || value > latest) ? value : latest), null);
const isoMin = (values: (string | null)[]): string | null =>
  values.reduce<string | null>((soonest, value) => (value !== null && (soonest === null || value < soonest) ? value : soonest), null);

function feedGroup(tasks: SchedulerTask[], nowMs: number): FeedGroupEntry {
  // Failing directories first inside the group too, so opening it shows the problem.
  const ordered = [...tasks].sort((a, b) => Number(isFailing(b)) - Number(isFailing(a)) || a.name.localeCompare(b.name));
  return {
    type: "feedGroup",
    key: "group:feed",
    tasks: ordered,
    failingCount: tasks.filter(isFailing).length,
    lastRunAt: isoMax(tasks.map((task) => lastRun(task.state)?.at ?? null)),
    nextScheduledAt: isoMin(tasks.map((task) => nextRun(task, nowMs))),
  };
}

const entryFailing = (entry: AutomationEntry): boolean => (entry.type === "task" ? entry.failing : entry.failingCount > 0);
const entryKindRank = (entry: AutomationEntry): number => KIND_ORDER.indexOf(entry.type === "task" ? taskKind(entry.task) : "feed");
const entryName = (entry: AutomationEntry): string => (entry.type === "task" ? entry.task.name : "");

function taskEntries(tasks: readonly SchedulerTask[]): TaskEntry[] {
  const seen = new Map<string, number>();
  return tasks.map((task) => {
    const identity = `${task.origin}:${task.id}`;
    const occurrence = seen.get(identity) ?? 0;
    seen.set(identity, occurrence + 1);
    return { type: "task", key: `task:${identity}:${occurrence}`, task, failing: isFailing(task) };
  });
}

/** The screen's rows: failing first, then by kind, then by name. `nowMs` is when the list was read. */
export function automationEntries(tasks: readonly SchedulerTask[], nowMs: number): AutomationEntry[] {
  const feeds = tasks.filter((task) => taskKind(task) === "feed");
  const singles: AutomationEntry[] = taskEntries(tasks.filter((task) => taskKind(task) !== "feed"));
  const entries = feeds.length > 0 ? [...singles, feedGroup(feeds, nowMs)] : singles;
  return entries.sort(
    (a, b) => Number(entryFailing(b)) - Number(entryFailing(a)) || entryKindRank(a) - entryKindRank(b) || entryName(a).localeCompare(entryName(b)),
  );
}

export type ScheduleUnit = "day" | "hour" | "minute" | "second";

export type ScheduleDescription =
  { type: "interval"; amount: number; unit: ScheduleUnit } | { type: "daily"; utcHour: number; utcMinute: number } | { type: "unknown" };

const MS_PER_SECOND = 1000;
const UNIT_MS: readonly { unit: ScheduleUnit; ms: number }[] = [
  { unit: "day", ms: 86_400_000 },
  { unit: "hour", ms: 3_600_000 },
  { unit: "minute", ms: 60_000 },
  { unit: "second", ms: MS_PER_SECOND },
];
const MAX_HOUR = 23;
const MAX_MINUTE = 59;

function describeInterval(intervalMs: number): ScheduleDescription {
  const fit = UNIT_MS.find(({ ms }) => intervalMs % ms === 0);
  // Not a whole number of seconds: say the configured interval in seconds, fraction and all.
  if (fit === undefined) return { type: "interval", amount: intervalMs / MS_PER_SECOND, unit: "second" };
  return { type: "interval", amount: intervalMs / fit.ms, unit: fit.unit };
}

const isTwoDigits = (text: string | undefined): text is string =>
  text !== undefined && text.length === 2 && [...text].every((char) => char >= "0" && char <= "9");

// The scheduler's own rule for a daily time: exactly HH:MM, digits only, in range.
function describeDaily(time: string): ScheduleDescription {
  const [hourText, minuteText, ...rest] = time.split(":");
  if (rest.length > 0 || !isTwoDigits(hourText) || !isTwoDigits(minuteText)) return { type: "unknown" };
  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (hour > MAX_HOUR || minute > MAX_MINUTE) return { type: "unknown" };
  return { type: "daily", utcHour: hour, utcMinute: minute };
}

export function describeSchedule(schedule: SchedulerSchedule | null): ScheduleDescription {
  if (schedule === null) return { type: "unknown" };
  return schedule.type === "interval" ? describeInterval(schedule.intervalMs) : describeDaily(schedule.time);
}

/** The instant today (UTC date of `now`) that a daily UTC time falls on, for showing in the
 *  viewer's zone. Today rather than a fixed date, so a zone with daylight saving shows today's
 *  offset. */
export const dailyInstant = (utcHour: number, utcMinute: number, now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), utcHour, utcMinute));

/** A user task the scheduler would refuse to register: it needs a non-blank prompt and a valid
 *  schedule, and skips the entry (with only a log line) when either is missing. */
export function wontRun(task: SchedulerTask): boolean {
  if (task.origin !== "user" || !task.enabled) return false;
  return task.prompt === null || task.prompt.trim().length === 0 || describeSchedule(task.schedule).type === "unknown";
}
