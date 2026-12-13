// The Automations screen's wire shapes (#4014): what parses, and what is dropped without blanking the list.
import { describe, it, expect } from "vitest";
import { readSchedulerLogsBody, readSchedulerTasksBody } from "../../common/schedulerTasks";

const STATE = {
  taskId: "user.a",
  lastRunAt: "2026-12-13T20:00:00.000Z",
  lastRunResult: "success",
  lastRunDurationMs: 9,
  lastErrorMessage: null,
  consecutiveFailures: 0,
  totalRuns: 3,
  nextScheduledAt: "2026-12-14T20:00:00.000Z",
};
// What the screen keeps of a state: everything but the duration, which it does not show.
const { lastRunDurationMs: _duration, ...KEPT_STATE } = STATE;
// The shape the live server answers with, a system task and a user task.
const SYSTEM = {
  id: "system.worklog",
  name: "Dev worklog",
  description: "Periodic worklog",
  schedule: { type: "interval", intervalMs: 21_600_000 },
  missedRunPolicy: "run-once",
  state: { ...STATE, taskId: "system.worklog" },
  origin: "system",
};
const USER = {
  id: "a",
  name: "news",
  description: "",
  schedule: { type: "daily", time: "20:00" },
  enabled: true,
  roleId: "general",
  prompt: "do it",
  origin: "user",
  state: STATE,
};

describe("readSchedulerTasksBody", () => {
  it("reads the server's own shape", () => {
    const tasks = readSchedulerTasksBody({ tasks: [SYSTEM, USER] });
    expect(tasks).toEqual([
      {
        id: "system.worklog",
        name: "Dev worklog",
        description: "Periodic worklog",
        origin: "system",
        schedule: { type: "interval", intervalMs: 21_600_000 },
        enabled: true,
        prompt: null,
        state: { ...KEPT_STATE, taskId: "system.worklog" },
      },
      {
        id: "a",
        name: "news",
        description: "",
        origin: "user",
        schedule: { type: "daily", time: "20:00" },
        enabled: true,
        prompt: "do it",
        state: KEPT_STATE,
      },
    ]);
  });

  it.each([null, undefined, 1, "x", [], {}, { tasks: "no" }, { tasks: null }])("refuses a body that is not one: %j", (body) => {
    expect(readSchedulerTasksBody(body)).toBeNull();
  });

  it.each([
    ["not an object", null],
    ["a primitive", 3],
    ["no id", { ...USER, id: undefined }],
    ["an empty id", { ...USER, id: "" }],
    ["an unknown origin", { ...USER, origin: "plugin" }],
    ["no origin (a malformed tasks.json entry the server passed through)", { id: "x", prompt: "p" }],
  ])("drops a row with %s and keeps the rest", (_label, row) => {
    expect(readSchedulerTasksBody({ tasks: [row, USER] })?.map((task) => task.id)).toEqual(["a"]);
  });

  it("names a task by its id when it has no name, and lists an unreadable schedule as null", () => {
    const [task] = readSchedulerTasksBody({ tasks: [{ ...USER, name: 5, description: null, schedule: { type: "weekly" } }] }) ?? [];
    expect(task?.name).toBe("a");
    expect(task?.description).toBe("");
    expect(task?.schedule).toBeNull();
  });

  it.each([
    [{ type: "interval", intervalMs: 0 }, null],
    [{ type: "interval", intervalMs: -5 }, null],
    [{ type: "interval", intervalMs: "60000" }, null],
    [{ type: "daily" }, null],
    ["daily 09:00", null],
    [
      { type: "daily", time: "09:00" },
      { type: "daily", time: "09:00" },
    ],
  ])("schedule %j reads as %j", (schedule, expected) => {
    expect(readSchedulerTasksBody({ tasks: [{ ...USER, schedule }] })?.[0]?.schedule).toEqual(expected);
  });

  it("treats only an explicit false as off, as the server does", () => {
    const read = (enabled: unknown) => readSchedulerTasksBody({ tasks: [{ ...USER, enabled }] })?.[0]?.enabled;
    expect(read(false)).toBe(false);
    expect(read(undefined)).toBe(true);
    expect(read("false")).toBe(true);
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["without a taskId", { ...STATE, taskId: undefined }],
    ["with an empty taskId, which would ask the log for every task", { ...STATE, taskId: "" }],
    ["with an unknown result", { ...STATE, lastRunResult: "maybe" }],
    ["with a non-numeric failure count", { ...STATE, consecutiveFailures: "0" }],
    ["with a non-string time", { ...STATE, lastRunAt: 5 }],
  ])("keeps the task but drops a state %s", (_label, state) => {
    const [task] = readSchedulerTasksBody({ tasks: [{ ...USER, state }] }) ?? [];
    expect(task?.id).toBe("a");
    expect(task?.state).toBeNull();
  });

  it("keeps a state that has never run", () => {
    const state = { ...STATE, lastRunAt: null, lastRunResult: null, nextScheduledAt: null, totalRuns: 0 };
    expect(readSchedulerTasksBody({ tasks: [{ ...USER, state }] })?.[0]?.state?.lastRunResult).toBeNull();
  });
});

describe("readSchedulerLogsBody", () => {
  const ENTRY = {
    taskId: "user.a",
    taskName: "news",
    scheduledFor: "2026-12-13T20:00:00.000Z",
    startedAt: "2026-12-13T20:00:18.710Z",
    completedAt: "2026-12-13T20:00:56.027Z",
    result: "success",
    durationMs: 37_313,
    trigger: "scheduled",
    chatSessionId: "s",
  };

  it("reads the server's own shape", () => {
    expect(readSchedulerLogsBody({ logs: [ENTRY, { ...ENTRY, result: "error", errorMessage: "boom" }] })).toEqual([
      { taskId: "user.a", startedAt: ENTRY.startedAt, result: "success", durationMs: 37_313, trigger: "scheduled", errorMessage: null },
      { taskId: "user.a", startedAt: ENTRY.startedAt, result: "error", durationMs: 37_313, trigger: "scheduled", errorMessage: "boom" },
    ]);
  });

  it.each([null, {}, { logs: {} }, []])("refuses a body that is not one: %j", (body) => {
    expect(readSchedulerLogsBody(body)).toBeNull();
  });

  it.each([
    ["no taskId", { ...ENTRY, taskId: undefined }],
    ["no startedAt", { ...ENTRY, startedAt: 1 }],
    ["an unknown result", { ...ENTRY, result: "ok" }],
    ["no duration", { ...ENTRY, durationMs: "1" }],
  ])("drops an entry with %s", (_label, entry) => {
    expect(readSchedulerLogsBody({ logs: [entry, ENTRY] })).toHaveLength(1);
  });
});
