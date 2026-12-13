// The Automations screen's reads (#4014). `null` is "could not read it", which the screen shows as a
// failure rather than as an empty list.
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { readSchedulerLogsBody, readSchedulerTasksBody, type SchedulerLogEntry, type SchedulerTask } from "../../common/schedulerTasks";

export const TASK_HISTORY_LIMIT = 20;

async function readJson<T>(url: string, read: (body: unknown) => T | null): Promise<T | null> {
  try {
    const res = await fetchWithTimeout(url);
    return res.ok ? read(await jsonBody(res)) : null;
  } catch {
    return null;
  }
}

export const loadSchedulerTasks = (): Promise<SchedulerTask[] | null> => readJson("/api/scheduler/tasks", readSchedulerTasksBody);

/** The newest runs of one task, by the id the log files it under (`state.taskId`). */
export function loadTaskHistory(logTaskId: string): Promise<SchedulerLogEntry[] | null> {
  const query = new URLSearchParams({ taskId: logTaskId, limit: String(TASK_HISTORY_LIMIT) });
  return readJson(`/api/scheduler/logs?${query.toString()}`, readSchedulerLogsBody);
}
