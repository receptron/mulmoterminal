// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import express from "express";
import { mkdtempSync, mkdirSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MISSED_RUN_POLICIES, SCHEDULE_TYPES } from "@receptron/task-scheduler";
import { appRequest } from "../../../helpers/appRequest.js";
import type { SystemTaskDef, TaskDefinition } from "@mulmoclaude/core/scheduler";
import {
  buildUserTaskDefinitions,
  loadUserTasks,
  mountSchedulerRoutes,
  initUserTaskScheduler,
  reconcileSystemTasks,
  resetLiveSchedulerForTesting,
  scheduleSkills,
} from "../../../../server/backends/scheduler/scheduler.js";
import { hostStateRoot } from "../../../../server/infra/fs/host-state-root.js";

// Mock the shared scheduler package so registration, the tick loop and the persistence adapter
// are observable without real timers or a real catch-up run. The SEED is deliberately left
// real — it writes into the temp workspace, and it is the half of #1581 this host owns.
const {
  registerTaskMock,
  startMock,
  configureSchedulerMock,
  initSchedulerMock,
  recordExternalRunMock,
  getSchedulerTasksMock,
  getSchedulerTaskStateMock,
  getSchedulerLogsMock,
  skillSchedulerMock,
} = vi.hoisted(() => ({
  registerTaskMock: vi.fn<(definition: TaskDefinition) => void>(),
  startMock: vi.fn(),
  configureSchedulerMock: vi.fn(),
  initSchedulerMock: vi.fn(async () => {}),
  recordExternalRunMock: vi.fn(async () => {}),
  getSchedulerTasksMock: vi.fn(() => [] as unknown[]),
  getSchedulerTaskStateMock: vi.fn((taskId: string) => ({ taskId, totalRuns: 0 })),
  getSchedulerLogsMock: vi.fn(async () => [] as unknown[]),
  // What the shared skill scheduler answers: how many it registered, and what it lists.
  skillSchedulerMock: {
    registered: 0,
    listed: [] as unknown[],
    refresh: vi.fn(),
    clear: vi.fn(),
    taskManager: null as { registerTask: (def: TaskDefinition) => void } | null,
  },
}));
const coreScheduler = await vi.importActual<typeof import("@mulmoclaude/core/scheduler")>("@mulmoclaude/core/scheduler");
vi.mock("@mulmoclaude/core/scheduler", async (importOriginal) => ({
  // Real: the skill reader parses a SKILL.md with it, and a user task claims its window with the real claimer.
  frontmatterString: (await importOriginal<typeof import("@mulmoclaude/core/scheduler")>()).frontmatterString,
  createWindowClaimer: (await importOriginal<typeof import("@mulmoclaude/core/scheduler")>()).createWindowClaimer,
  createTaskManager: () => ({ registerTask: registerTaskMock, start: startMock }),
  configureScheduler: configureSchedulerMock,
  initScheduler: initSchedulerMock,
  recordExternalRun: recordExternalRunMock,
  getSchedulerTasks: getSchedulerTasksMock,
  getSchedulerTaskState: getSchedulerTaskStateMock,
  getSchedulerLogs: getSchedulerLogsMock,
  planSkillTasks: () => ({ tasks: Array.from({ length: skillSchedulerMock.registered }), skipped: [] }),
  createSkillScheduler: (options: { taskManager: { registerTask: (def: TaskDefinition) => void } }) => {
    skillSchedulerMock.taskManager = options.taskManager;
    return {
      refresh: async () => {
        skillSchedulerMock.refresh();
        return skillSchedulerMock.registered;
      },
      clear: async () => {
        skillSchedulerMock.clear();
      },
      list: () => skillSchedulerMock.listed,
      runNow: async () => null,
    };
  },
}));

const sysTask = (id: string): SystemTaskDef => ({
  id,
  name: id,
  description: id,
  schedule: { type: SCHEDULE_TYPES.interval, intervalMs: 60 * 60 * 1000 },
  missedRunPolicy: MISSED_RUN_POLICIES.runOnce,
  run: async () => {},
});

const tempDirs: string[] = [];
const SESSION_ID = "11111111-1111-1111-1111-111111111111";
const spawnOk = () => SESSION_ID;
const claimAlways = async () => true;

function makeWorkspace(tasks?: unknown): string {
  const workspace = mkdtempSync(path.join(tmpdir(), "mt-sched-"));
  tempDirs.push(workspace);
  if (tasks !== undefined) {
    const dir = path.join(workspace, "config", "scheduler");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "tasks.json"), typeof tasks === "string" ? tasks : JSON.stringify(tasks));
  }
  return workspace;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("buildUserTaskDefinitions", () => {
  let spawned: string[];
  const spawnChat = (message: string) => {
    spawned.push(message);
    return SESSION_ID;
  };

  beforeEach(() => {
    spawned = [];
    recordExternalRunMock.mockClear();
  });

  it("registers only enabled tasks with a valid id, prompt, and schedule", () => {
    const tasks = [
      { id: "a", name: "Daily", schedule: { type: "daily", time: "11:00" }, enabled: true, prompt: "  do A  " },
      { id: "b", schedule: { type: "interval", intervalMs: 60000 }, enabled: true, prompt: "do B" },
      { id: "c", schedule: { type: "daily", time: "09:00" }, enabled: false, prompt: "disabled" },
      { id: "d", schedule: { type: "daily", time: "25:00" }, enabled: true, prompt: "bad hour" },
      { id: "e", schedule: { type: "daily", time: "9:00" }, enabled: true, prompt: "unpadded" },
      { id: "f", schedule: { type: "interval", intervalMs: 0 }, enabled: true, prompt: "bad interval" },
      { id: "", schedule: { type: "daily", time: "10:00" }, enabled: true, prompt: "no id" },
      { id: "g", schedule: { type: "daily", time: "10:00" }, enabled: true, prompt: "   " },
    ];

    const definitions = buildUserTaskDefinitions(tasks, spawnChat, claimAlways);

    expect(definitions.map((definition) => definition.id)).toEqual(["user.a", "user.b"]);
    expect(definitions[0].schedule).toEqual({ type: "daily", time: "11:00" });
  });

  // #4017: a second registration throws in the task manager, which stopped the whole scheduler.
  it("keeps the first registerable entry of a repeated id and skips the rest", async () => {
    const daily = { type: "daily", time: "20:00" };
    // Raw JSON, because 1e309 parses to Infinity — a schedule that must not claim the id either.
    const unregisterable: unknown[] = JSON.parse(`[
      { "id": "a", "schedule": { "type": "daily", "time": "20:00" }, "prompt": "   " },
      { "id": "a", "schedule": { "type": "daily", "time": "20:00" }, "enabled": false, "prompt": "off" },
      { "id": "a", "schedule": { "type": "daily", "time": "25:00" }, "prompt": "bad time" },
      { "id": "a", "schedule": { "type": "interval", "intervalMs": 1e309 }, "prompt": "infinite" }
    ]`);
    const tasks = [
      ...unregisterable,
      { id: "a", schedule: daily, prompt: "first" },
      { id: "b", schedule: daily, prompt: "b" },
      { id: "a", schedule: daily, prompt: "second" },
    ];

    const definitions = buildUserTaskDefinitions(tasks, spawnChat, claimAlways);

    expect(definitions.map((definition) => definition.id)).toEqual(["user.a", "user.b"]);
    await definitions[0]?.run({ taskId: "user.a", now: new Date(0) });
    expect(spawned).toEqual(["first"]);
  });

  it("rejects an interval that is not a finite number of milliseconds", () => {
    const tasks: unknown[] = JSON.parse(`[{ "id": "inf", "schedule": { "type": "interval", "intervalMs": 1e309 }, "prompt": "go" }]`);
    expect(buildUserTaskDefinitions(tasks, spawnChat, claimAlways)).toEqual([]);
  });

  it("treats an omitted enabled field as enabled (only explicit false disables)", () => {
    const tasks = [
      { id: "noflag", schedule: { type: "daily", time: "07:00" }, prompt: "go" },
      { id: "off", schedule: { type: "daily", time: "07:00" }, enabled: false, prompt: "x" },
    ];

    const definitions = buildUserTaskDefinitions(tasks, spawnChat, claimAlways);

    expect(definitions.map((definition) => definition.id)).toEqual(["user.noflag"]);
  });

  it("skips non-object array elements without throwing (non-fatal)", () => {
    const tasks = [null, 42, "nope", { id: "ok", schedule: { type: "daily", time: "08:00" }, enabled: true, prompt: "go" }];

    const definitions = buildUserTaskDefinitions(tasks, spawnChat, claimAlways);

    expect(definitions.map((definition) => definition.id)).toEqual(["user.ok"]);
  });

  it("a task's run spawns a chat seeded with the trimmed prompt", async () => {
    const tasks = [{ id: "a", schedule: { type: "daily", time: "11:00" }, enabled: true, prompt: "  nudge me  " }];

    const definitions = buildUserTaskDefinitions(tasks, spawnChat, claimAlways);
    await definitions[0].run({ taskId: "user.a", now: new Date(0) });

    expect(spawned).toEqual(["nudge me"]);
  });

  // User tasks get no catch-up in either host — what they get is a record of every run, so a
  // task that fired (or failed to) can be told apart from one that never came due (#1581).
  it("records the turn's outcome under the task-manager id, not merely the dispatch", async () => {
    const tasks = [{ id: "a", name: "Nudge", schedule: { type: "daily", time: "11:00" }, prompt: "go" }];
    let reportOutcome: ((outcome: { didError: boolean }, sessionId: string) => void | Promise<void>) | undefined;
    const spawnWithHook = (_message: string, onComplete?: (outcome: { didError: boolean }, sessionId: string) => void | Promise<void>) => {
      reportOutcome = onComplete;
      return SESSION_ID;
    };

    await buildUserTaskDefinitions(tasks, spawnWithHook, claimAlways)[0].run({ taskId: "user.a", now: new Date(0) });
    expect(recordExternalRunMock).not.toHaveBeenCalled(); // the turn has not finished yet
    await reportOutcome?.({ didError: true }, SESSION_ID);

    expect(recordExternalRunMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "user.a", name: "Nudge", chatSessionId: SESSION_ID, errorMessage: expect.stringContaining("did not complete") }),
    );
  });

  it("records a spawn that threw, and lets the failure reach the tick log", async () => {
    const tasks = [{ id: "a", schedule: { type: "daily", time: "11:00" }, prompt: "go" }];
    const throwing = () => {
      throw new Error("claude missing");
    };

    await expect(buildUserTaskDefinitions(tasks, throwing, claimAlways)[0].run({ taskId: "user.a", now: new Date(0) })).rejects.toThrow("claude missing");
    expect(recordExternalRunMock).toHaveBeenCalledWith(expect.objectContaining({ id: "user.a", errorMessage: "claude missing", chatSessionId: undefined }));
  });
});

// MulmoClaude registers the same tasks.json under the same ids on a shared workspace (#4022): a
// window runs on whichever host claims it first, and on no other.
describe("a user task's window", () => {
  const HOUR_MS = 60 * 60 * 1000;
  const NINE_AM = new Date(Date.UTC(2026, 11, 14, 9, 0));
  const tasks = [{ id: "a", schedule: { type: "interval", intervalMs: HOUR_MS }, prompt: "go" }];

  beforeEach(() => recordExternalRunMock.mockClear());

  it("does not run, or record a run, when the claim is refused", async () => {
    const spawn = vi.fn(() => SESSION_ID);
    const claim = vi.fn(async () => false);
    await buildUserTaskDefinitions(tasks, spawn, claim)[0]?.run({ taskId: "user.a", now: NINE_AM });
    expect(claim).toHaveBeenCalledWith("user.a", tasks[0]?.schedule, NINE_AM);
    expect(spawn).not.toHaveBeenCalled();
    expect(recordExternalRunMock).not.toHaveBeenCalled();
  });

  it("runs once between two hosts claiming in one root, and again in the next window", async () => {
    const root = makeWorkspace();
    const hostClaim = () => {
      const claimer = coreScheduler.createWindowClaimer({ info: () => {}, warn: () => {}, error: () => {} });
      return (taskId: string, schedule: Parameters<typeof claimer.claim>[2], now: Date) => claimer.claim(root, taskId, schedule, now);
    };
    const spawn = vi.fn(() => SESSION_ID);
    const [mine] = buildUserTaskDefinitions(tasks, spawn, hostClaim());
    const [theirs] = buildUserTaskDefinitions(tasks, spawn, hostClaim());
    await theirs?.run({ taskId: "user.a", now: NINE_AM });
    await mine?.run({ taskId: "user.a", now: new Date(NINE_AM.getTime() + 1000) });
    expect(spawn).toHaveBeenCalledTimes(1);
    await mine?.run({ taskId: "user.a", now: new Date(NINE_AM.getTime() + HOUR_MS) });
    expect(spawn).toHaveBeenCalledTimes(2);
  });
});

describe("loadUserTasks", () => {
  it("returns [] when the file is missing", () => {
    expect(loadUserTasks(makeWorkspace())).toEqual([]);
  });

  it("returns [] for malformed JSON (never throws)", () => {
    expect(loadUserTasks(makeWorkspace("{ not json"))).toEqual([]);
  });

  it("returns [] when the JSON is not an array", () => {
    expect(loadUserTasks(makeWorkspace({ tasks: [] }))).toEqual([]);
  });

  it("parses a valid task array", () => {
    const tasks = [{ id: "a", schedule: { type: "daily", time: "11:00" }, enabled: true, prompt: "go" }];
    expect(loadUserTasks(makeWorkspace(tasks))).toEqual(tasks);
  });
});

describe("mountSchedulerRoutes", () => {
  beforeEach(() => {
    getSchedulerTasksMock.mockReturnValue([]);
    getSchedulerLogsMock.mockClear();
  });

  it("GET /api/scheduler/tasks lists the persisted tasks with their execution state", async () => {
    const tasks = [{ id: "a", schedule: { type: "daily", time: "11:00" }, enabled: true, prompt: "go" }];
    const app = express();
    mountSchedulerRoutes(app, { workspace: makeWorkspace(tasks) });

    const res = await appRequest(app)("/api/scheduler/tasks");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ tasks: [{ ...tasks[0], origin: "user", state: { taskId: "user.a", totalRuns: 0 } }] });
  });

  // The reported symptom was as much "no way to tell whether it ever ran" as the missed run:
  // the old route answered from tasks.json only, so a system task appeared nowhere at all.
  it("GET /api/scheduler/tasks includes the system tasks the adapter runs", async () => {
    getSchedulerTasksMock.mockReturnValue([{ id: "system.worklog", name: "Dev worklog", state: { taskId: "system.worklog", totalRuns: 2 } }]);
    const app = express();
    mountSchedulerRoutes(app, { workspace: makeWorkspace() });

    // No tasks.json in this workspace, so the system task is the whole list.
    expect(await (await appRequest(app)("/api/scheduler/tasks")).json()).toEqual({
      tasks: [expect.objectContaining({ id: "system.worklog", origin: "system" })],
    });
  });

  it("GET /api/scheduler/logs passes the filters through, capping the limit", async () => {
    const app = express();
    mountSchedulerRoutes(app, { workspace: makeWorkspace() });

    const res = await appRequest(app)("/api/scheduler/logs?taskId=system.worklog&limit=9000&since=2026-01-01T00:00:00.000Z");
    expect(res.status).toBe(200);
    expect(getSchedulerLogsMock).toHaveBeenCalledWith({ taskId: "system.worklog", limit: 500, since: "2026-01-01T00:00:00.000Z" });
  });

  it("GET /api/scheduler/logs reads an absent filter as unset, not as a bad request", async () => {
    const app = express();
    mountSchedulerRoutes(app, { workspace: makeWorkspace() });

    await appRequest(app)("/api/scheduler/logs?limit=notanumber");
    expect(getSchedulerLogsMock).toHaveBeenCalledWith({ taskId: undefined, limit: undefined, since: undefined });
  });
});

describe("initUserTaskScheduler", () => {
  // Every call gets a disposable home: state and logs now hang off the HOST STATE ROOT, so a
  // spec that let it default would file them in the home of whoever runs the suite.
  let home = "";

  beforeEach(() => {
    home = mkdtempSync(path.join(tmpdir(), "mt-home-"));
    tempDirs.push(home);
    registerTaskMock.mockClear();
    startMock.mockClear();
    initSchedulerMock.mockClear();
    configureSchedulerMock.mockClear();
    // The system-task queue is module state, and one test below leaves the adapter hanging on purpose.
    resetLiveSchedulerForTesting();
  });

  it("hands the system tasks to the persistence adapter and starts the tick loop with zero user tasks", async () => {
    const count = initUserTaskScheduler({
      workspace: makeWorkspace(),
      spawnChat: spawnOk,
      systemTasks: [sysTask("system:feed-refresh")],
      home,
    });
    expect(count).toBe(0); // zero USER tasks
    // System tasks are NOT registered directly any more — registering them there is what left
    // them with no state and no catch-up (#1581).
    expect(registerTaskMock).not.toHaveBeenCalled();
    expect(startMock).toHaveBeenCalledTimes(1); // started despite zero user tasks
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalledWith(expect.anything(), [expect.objectContaining({ id: "system:feed-refresh" })]));
  });

  // The tick loop must not wait for the adapter's seed + catch-up, however long that takes: a
  // user task's window is one-shot (no catch-up in either host), so a tick it misses is a
  // reminder that never fires. A system task registered a moment late loses at most one run, and
  // its work is covered by the next one. Both sides of this were flagged in review, in turn.
  it("ticks without waiting for the adapter's catch-up to finish", async () => {
    initSchedulerMock.mockImplementationOnce(() => new Promise<void>(() => {})); // never settles

    initUserTaskScheduler({
      workspace: makeWorkspace([{ id: "a", schedule: { type: "daily", time: "11:00" }, prompt: "go" }]),
      spawnChat: spawnOk,
      systemTasks: [sysTask("system:feed-refresh")],
      home,
    });

    expect(startMock).toHaveBeenCalledTimes(1); // already ticking, with the adapter still going
    // Then let the adapter reach `initScheduler` before this test ends. Not decoration: the seed
    // ahead of it is real file I/O, and a call still in flight lands in a LATER test's counts —
    // which is how this file went green here and red on the slower CI runner.
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalledTimes(1));
  });

  // And a broken adapter must not leave the user's own tasks dead in the water either.
  it("still ticks when the adapter fails to start", async () => {
    initSchedulerMock.mockRejectedValueOnce(new Error("disk full"));

    initUserTaskScheduler({
      workspace: makeWorkspace([{ id: "a", schedule: { type: "daily", time: "11:00" }, prompt: "go" }]),
      spawnChat: spawnOk,
      systemTasks: [sysTask("system:feed-refresh")],
      home,
    });

    expect(startMock).toHaveBeenCalledTimes(1);
    // Same reason as above: don't leave the rejected adapter start in flight into the next test.
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalledTimes(1));
  });

  // Under the host state root, which on the managed workspace IS the workspace MulmoClaude claims in,
  // and under the task id MulmoClaude claims (`user.<id>`), so the two hosts meet on one claim.
  it("claims a user task's window under the host state root, by its task-manager id", async () => {
    const workspace = makeWorkspace([{ id: "a", schedule: { type: "interval", intervalMs: 60 * 60 * 1000 }, prompt: "go" }]);
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    const definition = registerTaskMock.mock.calls[0]?.[0];
    await definition?.run({ taskId: "user.a", now: new Date(Date.UTC(2026, 11, 14, 9, 0)) });
    const claims = path.join(hostStateRoot(workspace, home), coreScheduler.SKILL_CLAIMS_DIR, coreScheduler.claimDirName("user.a"));
    expect(readdirSync(claims)).toHaveLength(1);
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalled());
  });

  it("does not start the tick loop when there are no tasks at all", () => {
    initUserTaskScheduler({ workspace: makeWorkspace(), spawnChat: spawnOk, home });
    expect(registerTaskMock).not.toHaveBeenCalled();
    expect(startMock).not.toHaveBeenCalled();
    expect(initSchedulerMock).not.toHaveBeenCalled();
  });

  // Configured even then: the read-only routes and any later run recording reach the same
  // module-level config, and it touches no disk.
  it("configures the adapter even with no tasks at all", () => {
    initUserTaskScheduler({ workspace: makeWorkspace(), spawnChat: spawnOk, home });
    expect(configureSchedulerMock).toHaveBeenCalledWith(expect.objectContaining({ workspaceRoot: expect.any(String) }));
  });

  // #2024: the launcher defaults the workspace to the directory it was run from, so state and
  // logs filed under it land in someone's project — where they cannot be deleted, because the
  // next hourly run writes them again.
  it("keeps the adapter's state root out of a workspace that is not the managed one", () => {
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    const [config] = configureSchedulerMock.mock.calls[0] as [{ workspaceRoot: string }];
    expect(config.workspaceRoot.startsWith(workspace)).toBe(false);
    expect(config.workspaceRoot.startsWith(home)).toBe(true);
  });

  // The other direction of the same gate: on the managed workspace both hosts read each
  // other's state file, so it must stay exactly where MulmoClaude looks for it.
  it("leaves the state root ON the workspace when it is the managed one", () => {
    const workspace = makeWorkspace();
    const saved = process.env.MULMOCLAUDE_WORKSPACE_PATH;
    process.env.MULMOCLAUDE_WORKSPACE_PATH = workspace;
    try {
      initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
      expect(configureSchedulerMock).toHaveBeenCalledWith(expect.objectContaining({ workspaceRoot: workspace }));
    } finally {
      if (saved === undefined) delete process.env.MULMOCLAUDE_WORKSPACE_PATH;
      else process.env.MULMOCLAUDE_WORKSPACE_PATH = saved;
    }
  });

  // #4018: with every built-in off, the adapter's init — the only load of saved state into core's live map — never ran,
  // so user tasks read as never run and the next run's save reset every task's history.
  it("loads the saved state when only user tasks are scheduled", async () => {
    const count = initUserTaskScheduler({
      workspace: makeWorkspace([{ id: "a", schedule: { type: "daily", time: "11:00" }, prompt: "go" }]),
      spawnChat: spawnOk,
      home,
    });
    expect(count).toBe(1);
    expect(startMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalledWith(expect.anything(), []));
  });

  it("registers the user tasks on the manager and the system tasks through the adapter", async () => {
    const count = initUserTaskScheduler({
      workspace: makeWorkspace([{ id: "a", schedule: { type: "daily", time: "11:00" }, enabled: true, prompt: "go" }]),
      spawnChat: spawnOk,
      systemTasks: [sysTask("system:feed-refresh")],
      home,
    });
    expect(count).toBe(1); // one user task
    expect(registerTaskMock.mock.calls.map((call) => (call[0] as TaskDefinition).id)).toEqual(["user.a"]);
    expect(startMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalledTimes(1));
  });

  // #4017: with the definitions deduplicated, a repeated id can no longer throw out of the register
  // loop, so the tick loop starts and the built-in tasks are handed to the adapter.
  it("still starts when tasks.json repeats an id", async () => {
    const daily = { type: "daily", time: "20:00" };
    const count = initUserTaskScheduler({
      workspace: makeWorkspace([
        { id: "a", schedule: daily, prompt: "first" },
        { id: "a", schedule: daily, prompt: "second" },
        { id: "b", schedule: daily, prompt: "b" },
      ]),
      spawnChat: spawnOk,
      systemTasks: [sysTask("system:feed-refresh")],
      home,
    });
    expect(count).toBe(2);
    expect(registerTaskMock).toHaveBeenCalledTimes(2);
    expect(registerTaskMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: "user.a" }));
    expect(registerTaskMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ id: "user.b" }));
    expect(startMock).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalledTimes(1));
  });

  // The seed is what makes catch-up reachable at all: a task with no state entry is read as
  // "just registered" every boot, so a 6-hour worklog on a laptop never runs once (#1581).
  it("seeds first-run state for the system tasks before the adapter loads it", async () => {
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, systemTasks: [sysTask("system.worklog")], home });

    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalled());
    const state: Record<string, { lastRunAt: string | null; totalRuns: number }> = JSON.parse(
      await readFile(path.join(hostStateRoot(workspace, home), "config", "scheduler", "state.json"), "utf-8"),
    );
    expect(state["system.worklog"].lastRunAt).not.toBeNull();
    expect(state["system.worklog"].totalRuns).toBe(0); // seeded, not claimed to have run
  });
});

describe("scheduleSkills", () => {
  let home = "";
  const userDir = () => path.join(home, ".claude", "skills");

  beforeEach(() => {
    home = mkdtempSync(path.join(tmpdir(), "mt-home-"));
    tempDirs.push(home);
    startMock.mockClear();
    initSchedulerMock.mockClear();
    skillSchedulerMock.registered = 0;
    skillSchedulerMock.listed = [];
    skillSchedulerMock.refresh.mockClear();
    skillSchedulerMock.clear.mockClear();
    resetLiveSchedulerForTesting();
  });

  afterEach(() => resetLiveSchedulerForTesting());

  it("does nothing before the scheduler has booted", () => {
    expect(scheduleSkills({ spawnChat: spawnOk, workspace: makeWorkspace(), projectRoots: () => [], userDir: userDir() })).toBeNull();
  });

  // The #4018 rule again, for skills: they arrive after a boot that had nothing to schedule, so
  // they must start the tick loop AND have the saved state loaded, or their first run saves over
  // every task's history.
  it("starts ticking and loads the saved state when only skills are scheduled", async () => {
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    expect(startMock).not.toHaveBeenCalled();
    skillSchedulerMock.registered = 1;
    const schedules = scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() });
    await schedules?.sync();
    expect(startMock).toHaveBeenCalled();
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalledWith(expect.anything(), []));
  });

  it("does not reload the state when the boot already asked for it", async () => {
    const workspace = makeWorkspace([{ id: "a", schedule: { type: "daily", time: "11:00" }, prompt: "go" }]);
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalledTimes(1));
    skillSchedulerMock.registered = 1;
    await scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() })?.sync();
    expect(initSchedulerMock).toHaveBeenCalledTimes(1);
  });

  const initCallIds = (): string[][] =>
    initSchedulerMock.mock.calls.map((call: unknown[]) => (Array.isArray(call[1]) ? call[1].map((task: SystemTaskDef) => task.id) : []));

  it("retries a failed boot load with the boot's own system tasks before registering", async () => {
    initSchedulerMock.mockRejectedValueOnce(new Error("EACCES"));
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home, systemTasks: [sysTask("system:a")] });
    skillSchedulerMock.registered = 1;
    await scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() })?.sync();
    expect(initCallIds()).toEqual([["system:a"], ["system:a"]]);
  });

  it("retries a failed load with what a later save asked for, never an older or empty set", async () => {
    // Both the pass that starts with the instance and the one awaited here fail to load.
    initSchedulerMock.mockRejectedValueOnce(new Error("EACCES")).mockRejectedValueOnce(new Error("EACCES"));
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    skillSchedulerMock.registered = 1;
    const schedules = scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() });
    await schedules?.sync();
    expect(initCallIds()).toEqual([[], []]);
    expect(startMock).not.toHaveBeenCalled();
    initSchedulerMock.mockRejectedValueOnce(new Error("EACCES"));
    await reconcileSystemTasks([sysTask("system:b")]);
    await schedules?.sync();
    expect(initCallIds()).toEqual([[], [], ["system:b"], ["system:b"]]);
    await schedules?.sync();
    expect(initCallIds()).toHaveLength(4);
  });

  it("waits for a load already under way instead of asking for a second one", async () => {
    const settle: Array<() => void> = [];
    initSchedulerMock.mockImplementationOnce(() => new Promise<void>((resolve) => settle.push(resolve)));
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home, systemTasks: [sysTask("system:a")] });
    await vi.waitFor(() => expect(initSchedulerMock).toHaveBeenCalledTimes(1));
    skillSchedulerMock.registered = 1;
    const pass = scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() })?.sync();
    await new Promise((resolve) => setTimeout(resolve, 50));
    settle.forEach((resolve) => resolve());
    await pass;
    expect(initCallIds()).toEqual([["system:a"]]);
  });

  it("loads again when a later replacement failed, with what that replacement asked for", async () => {
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    skillSchedulerMock.registered = 1;
    const schedules = scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() });
    await schedules?.sync();
    expect(initCallIds()).toEqual([[]]);
    initSchedulerMock.mockRejectedValueOnce(new Error("EIO"));
    await reconcileSystemTasks([sysTask("system:b")]);
    // A skill edited after the failure is what asks for the state again.
    mkdirSync(path.join(userDir(), "news"), { recursive: true });
    writeFileSync(path.join(userDir(), "news", "SKILL.md"), "---\ndescription: n\nschedule: interval 1h\n---\n");
    await schedules?.sync();
    expect(initCallIds()).toEqual([[], ["system:b"], ["system:b"]]);
  });

  it("stops the skills at once when a reload fails, with nothing on disk changed, and resumes after a good one", async () => {
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    skillSchedulerMock.registered = 1;
    const schedules = scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() });
    await schedules?.sync();
    expect(skillSchedulerMock.refresh).toHaveBeenCalledTimes(1);
    // The Settings save and the retry the failure triggers both fail.
    initSchedulerMock.mockRejectedValueOnce(new Error("EIO")).mockRejectedValueOnce(new Error("EIO"));
    await reconcileSystemTasks([sysTask("system:b")]);
    await vi.waitFor(() => expect(skillSchedulerMock.clear).toHaveBeenCalled());
    await schedules?.sync();
    expect(initCallIds()).toEqual([[], ["system:b"], ["system:b"], ["system:b"]]);
    expect(skillSchedulerMock.refresh).toHaveBeenCalledTimes(2);
  });

  it("skips a skill's run while the state is not loaded, from the failure on, and runs it again after a good load", async () => {
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    skillSchedulerMock.registered = 1;
    const schedules = scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() });
    await schedules?.sync();
    const run = vi.fn(async () => {});
    skillSchedulerMock.taskManager?.registerTask({ id: "skill.beat", schedule: { type: "interval", intervalMs: 60_000 }, run });
    const registered = registerTaskMock.mock.calls.at(-1)?.[0] as TaskDefinition;
    const tick = { taskId: "skill.beat", now: new Date() };
    await registered.run(tick);
    expect(run).toHaveBeenCalledTimes(1);
    // The pass the failure starts is still waiting on its own retry when the tick comes.
    const settle: Array<() => void> = [];
    initSchedulerMock
      .mockRejectedValueOnce(new Error("EIO"))
      .mockImplementationOnce(() => new Promise<void>((_resolve, reject) => settle.push(() => reject(new Error("EIO")))));
    await reconcileSystemTasks([sysTask("system:b")]);
    await registered.run(tick);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(settle).toHaveLength(1));
    settle.forEach((fail) => fail());
    await vi.waitFor(() => expect(skillSchedulerMock.clear).toHaveBeenCalled());
    await schedules?.sync();
    await registered.run(tick);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("does not keep retrying on its own while the load keeps failing", async () => {
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    skillSchedulerMock.registered = 1;
    const schedules = scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() });
    await schedules?.sync();
    initSchedulerMock.mockImplementation(async () => {
      throw new Error("EIO");
    });
    try {
      await reconcileSystemTasks([sysTask("system:b")]);
      await new Promise((resolve) => setTimeout(resolve, 100));
      // The save, and the one retry its failure triggers; the next poll is the next try.
      expect(initCallIds()).toEqual([[], ["system:b"], ["system:b"]]);
    } finally {
      initSchedulerMock.mockImplementation(async () => {});
    }
  });

  it("shows an interval shorter than a tick as once a tick, the way it runs", async () => {
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    skillSchedulerMock.listed = [{ id: "skill.fast", name: "fast", description: "d", schedule: { type: "interval", intervalMs: 10_000 } }];
    scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() });
    const app = express();
    mountSchedulerRoutes(app, { workspace });
    const body: unknown = await (await appRequest(app)("/api/scheduler/tasks")).json();
    expect(body).toMatchObject({ tasks: [{ id: "skill.fast", schedule: { type: "interval", intervalMs: 60_000 } }] });
  });

  it("GET /api/scheduler/tasks lists the skill tasks, a project's named with its directory", async () => {
    const workspace = makeWorkspace();
    initUserTaskScheduler({ workspace, spawnChat: spawnOk, home });
    const daily = { type: "daily", time: "09:00" };
    skillSchedulerMock.listed = [
      { id: "skill.news", name: "news", description: "Scheduled skill: news — n", schedule: daily },
      { id: "skill.proj-x-1.news", name: "news", description: "Scheduled skill: news in /work/alpha — n", schedule: daily, cwd: "/work/alpha" },
    ];
    scheduleSkills({ spawnChat: spawnOk, workspace, projectRoots: () => [], userDir: userDir() });
    const app = express();
    mountSchedulerRoutes(app, { workspace });
    const body: unknown = await (await appRequest(app)("/api/scheduler/tasks")).json();
    expect(body).toEqual({
      tasks: [
        {
          id: "skill.news",
          name: "news",
          description: "Scheduled skill: news — n",
          schedule: daily,
          origin: "skill",
          project: null,
          state: { taskId: "skill.news", totalRuns: 0 },
        },
        {
          id: "skill.proj-x-1.news",
          name: "news (alpha)",
          description: "Scheduled skill: news in /work/alpha — n",
          schedule: daily,
          origin: "skill",
          project: "/work/alpha",
          state: { taskId: "skill.proj-x-1.news", totalRuns: 0 },
        },
      ],
    });
  });
});
