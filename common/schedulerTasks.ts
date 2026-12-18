// What the Automations screen reads: `GET /api/scheduler/tasks` and `GET /api/scheduler/logs`
// (server/backends/scheduler/scheduler.ts, shaped like MulmoClaude's schedulerTasks route).
//
// The server mirrors `tasks.json` without validating it, so a row here can be anything a person
// typed. A row that does not parse is dropped rather than the whole list.
import { isRecord } from "./isRecord.js";
import { isUnknownArray } from "./isUnknownArray.js";

/** The insights refresh's id: the server registers it, and Automations picks it out as a detached run. */
export const REPO_INSIGHTS_TASK_ID = "system.repo-insights";

/** `daily.time` is `HH:MM` in UTC: the engine fires on UTC. */
export type SchedulerSchedule = { type: "interval"; intervalMs: number } | { type: "daily"; time: string };

export type SchedulerRunResult = "success" | "error" | "skipped";

export interface SchedulerTaskState {
  /** The id the run log files this task under — for a user task, not the id it is listed by. */
  taskId: string;
  lastRunAt: string | null;
  lastRunResult: SchedulerRunResult | null;
  lastErrorMessage: string | null;
  consecutiveFailures: number;
  totalRuns: number;
  nextScheduledAt: string | null;
}

export type SchedulerTaskOrigin = "system" | "user" | "skill";

export interface SchedulerTask {
  id: string;
  name: string;
  description: string;
  origin: SchedulerTaskOrigin;
  /** Null when the schedule is one this screen cannot describe; the task is still listed. */
  schedule: SchedulerSchedule | null;
  /** Only a user task can be switched off; everything else is listed because it is registered. */
  enabled: boolean;
  /** A user task's prompt. */
  prompt: string | null;
  state: SchedulerTaskState | null;
}

export interface SchedulerLogEntry {
  taskId: string;
  startedAt: string;
  result: SchedulerRunResult;
  durationMs: number;
  trigger: string;
  errorMessage: string | null;
}

const RUN_RESULTS: readonly SchedulerRunResult[] = ["success", "error", "skipped"];
const ORIGINS: readonly SchedulerTaskOrigin[] = ["system", "user", "skill"];

const isRunResult = (value: unknown): value is SchedulerRunResult => RUN_RESULTS.some((result) => result === value);
const isOrigin = (value: unknown): value is SchedulerTaskOrigin => ORIGINS.some((origin) => origin === value);
const isNullableString = (value: unknown): value is string | null => value === null || typeof value === "string";
const stringOr = (value: unknown, fallback: string): string => (typeof value === "string" ? value : fallback);

function readSchedule(value: unknown): SchedulerSchedule | null {
  if (!isRecord(value)) return null;
  if (value.type === "interval" && typeof value.intervalMs === "number" && value.intervalMs > 0) {
    return { type: "interval", intervalMs: value.intervalMs };
  }
  if (value.type === "daily" && typeof value.time === "string") return { type: "daily", time: value.time };
  return null;
}

function readState(value: unknown): SchedulerTaskState | null {
  // An empty id would ask the log route for every task's runs (it reads `taskId=` as unset).
  if (!isRecord(value) || typeof value.taskId !== "string" || value.taskId.length === 0) return null;
  if (!isNullableString(value.lastRunAt) || !isNullableString(value.nextScheduledAt) || !isNullableString(value.lastErrorMessage)) return null;
  if (value.lastRunResult !== null && !isRunResult(value.lastRunResult)) return null;
  if (typeof value.consecutiveFailures !== "number" || typeof value.totalRuns !== "number") return null;
  return {
    taskId: value.taskId,
    lastRunAt: value.lastRunAt,
    lastRunResult: value.lastRunResult,
    lastErrorMessage: value.lastErrorMessage,
    consecutiveFailures: value.consecutiveFailures,
    totalRuns: value.totalRuns,
    nextScheduledAt: value.nextScheduledAt,
  };
}

function readTask(value: unknown): SchedulerTask | null {
  if (!isRecord(value) || typeof value.id !== "string" || value.id.length === 0 || !isOrigin(value.origin)) return null;
  return {
    id: value.id,
    name: stringOr(value.name, value.id),
    description: stringOr(value.description, ""),
    origin: value.origin,
    schedule: readSchedule(value.schedule),
    // The server's own rule: only an explicit `false` turns a task off.
    enabled: value.enabled !== false,
    prompt: typeof value.prompt === "string" ? value.prompt : null,
    state: readState(value.state),
  };
}

function readLogEntry(value: unknown): SchedulerLogEntry | null {
  if (!isRecord(value) || typeof value.taskId !== "string" || typeof value.startedAt !== "string") return null;
  if (!isRunResult(value.result) || typeof value.durationMs !== "number") return null;
  return {
    taskId: value.taskId,
    startedAt: value.startedAt,
    result: value.result,
    durationMs: value.durationMs,
    trigger: stringOr(value.trigger, ""),
    errorMessage: typeof value.errorMessage === "string" ? value.errorMessage : null,
  };
}

const present = <T>(value: T | null): value is T => value !== null;

/** A `GET /api/scheduler/tasks` body, or null when it is not one. */
export function readSchedulerTasksBody(body: unknown): SchedulerTask[] | null {
  if (!isRecord(body) || !isUnknownArray(body.tasks)) return null;
  return body.tasks.map(readTask).filter(present);
}

/** A `GET /api/scheduler/logs` body, or null when it is not one. */
export function readSchedulerLogsBody(body: unknown): SchedulerLogEntry[] | null {
  if (!isRecord(body) || !isUnknownArray(body.logs)) return null;
  return body.logs.map(readLogEntry).filter(present);
}
