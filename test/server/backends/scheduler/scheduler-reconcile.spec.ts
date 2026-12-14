// @vitest-environment node
//
// #2626. The system tasks are rebuilt in a running server when a setting they are built from moves.
// Against the REAL task-manager and adapter: what can go wrong is theirs — a second registration of
// one id throws, and the adapter's list is what /api/scheduler/tasks reports.
import { describe, it, expect, vi, afterEach } from "vitest";
import express from "express";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { MISSED_RUN_POLICIES, SCHEDULE_TYPES } from "@receptron/task-scheduler";
import type { ITaskManager, SystemTaskDef, TaskDefinition } from "@mulmoclaude/core/scheduler";
import { appRequest } from "../../../helpers/appRequest.js";
import { hostStateRoot } from "../../../../server/infra/fs/host-state-root.js";

const created = vi.hoisted(() => ({ managers: [] as ITaskManager[], registered: new Map<string, TaskDefinition>() }));
vi.mock("@mulmoclaude/core/scheduler", async (importOriginal) => {
  const real = await importOriginal<typeof import("@mulmoclaude/core/scheduler")>();
  return {
    ...real,
    // The real one, kept so the spec can ask it what is registered and whether it was started.
    createTaskManager: (...args: Parameters<typeof real.createTaskManager>) => {
      const manager = real.createTaskManager(...args);
      const started = { value: false };
      const watched: ITaskManager = {
        ...manager,
        // Kept so a spec can fire a registered run the way a tick would.
        registerTask: (definition) => {
          manager.registerTask(definition);
          created.registered.set(definition.id, definition);
        },
        start: () => {
          started.value = true;
          manager.start();
        },
      };
      Object.defineProperty(watched, "started", { get: () => started.value });
      created.managers.push(watched);
      return watched;
    },
  };
});

const { initUserTaskScheduler, mountSchedulerRoutes, reconcileSystemTasks, resetLiveSchedulerForTesting } =
  await import("../../../../server/backends/scheduler/scheduler.js");
const { getSchedulerTasks, resetSchedulerForTesting } = await import("@mulmoclaude/core/scheduler");

const dirs: string[] = [];
afterEach(() => {
  created.managers.forEach((manager) => manager.stop());
  created.managers.length = 0;
  created.registered.clear();
  resetLiveSchedulerForTesting();
  resetSchedulerForTesting();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const HOUR_MS = 3_600_000;
const task = (id: string, intervalHours = 1): SystemTaskDef => ({
  id,
  name: id,
  description: id,
  schedule: { type: SCHEDULE_TYPES.interval, intervalMs: intervalHours * HOUR_MS },
  missedRunPolicy: MISSED_RUN_POLICIES.skip,
  run: vi.fn(async () => {}),
});

function boot(systemTasks: SystemTaskDef[]): ITaskManager {
  const workspace = mkdtempSync(path.join(tmpdir(), "mt-reconcile-"));
  dirs.push(workspace);
  initUserTaskScheduler({ workspace, spawnChat: () => "session", systemTasks, home: workspace });
  const manager = created.managers.at(-1);
  if (!manager) throw new Error("no task manager was created");
  return manager;
}

const registered = (manager: ITaskManager) =>
  manager
    .listTasks()
    .map((summary) => summary.id)
    .sort();
const reported = () =>
  getSchedulerTasks()
    .map((entry) => entry.id)
    .sort();
const started = (manager: ITaskManager) => Reflect.get(manager, "started") === true;

describe("reconcileSystemTasks", () => {
  it("adds a task to a running set without registering the others twice", async () => {
    const manager = boot([task("system.a")]);
    await reconcileSystemTasks([]); // waits for the boot registration queued ahead of it
    await reconcileSystemTasks([task("system.a"), task("system.b")]);
    expect(registered(manager)).toEqual(["system.a", "system.b"]);
    expect(reported()).toEqual(["system.a", "system.b"]);
  });

  it("removes a task that was switched off, from the manager and from what the API reports", async () => {
    const manager = boot([task("system.a"), task("system.b")]);
    await reconcileSystemTasks([task("system.b")]);
    expect(registered(manager)).toEqual(["system.b"]);
    expect(reported()).toEqual(["system.b"]);
    await reconcileSystemTasks([]);
    expect(registered(manager)).toEqual([]);
    expect(reported()).toEqual([]);
  });

  it("applies a new interval to a task that stays registered", async () => {
    const manager = boot([task("system.worklog", 6)]);
    await reconcileSystemTasks([task("system.worklog", 12)]);
    expect(manager.listTasks().map((summary) => summary.schedule)).toEqual([{ type: SCHEDULE_TYPES.interval, intervalMs: 12 * HOUR_MS }]);
  });

  it("starts ticking when a server that booted with nothing to schedule is given a task", async () => {
    const manager = boot([]);
    expect(started(manager)).toBe(false);
    await reconcileSystemTasks([task("system.a")]);
    expect(started(manager)).toBe(true);
    expect(registered(manager)).toEqual(["system.a"]);
  });

  it("runs overlapping rebuilds one after the other, ending on the last", async () => {
    const manager = boot([task("system.a")]);
    const rebuilds = [[task("system.a"), task("system.b")], [task("system.b")], [task("system.a"), task("system.c")]].map((set) => reconcileSystemTasks(set));
    await Promise.all(rebuilds);
    expect(registered(manager)).toEqual(["system.a", "system.c"]);
    expect(reported()).toEqual(["system.a", "system.c"]);
  });

  it("does nothing before the scheduler has booted", async () => {
    await expect(reconcileSystemTasks([task("system.a")])).resolves.toBeUndefined();
    expect(created.managers).toHaveLength(0);
  });

  // Codex on #2645: a rebuild reloads the adapter's state from disk, so a run still going when it
  // did could have its state write lost, and its window caught up again.
  it("waits for a run that is still going before it reloads anything", async () => {
    let finish = () => {};
    const worklog = task("system.worklog");
    worklog.run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    boot([worklog]);
    await reconcileSystemTasks([]).then(() => reconcileSystemTasks([worklog]));
    // A window after boot: core leaves one that began before the process started to the catch-up.
    const firing = created.registered.get("system.worklog")?.run({ taskId: "system.worklog", now: new Date(Date.now() + HOUR_MS) });
    let rebuilt = false;
    const rebuild = reconcileSystemTasks([task("system.worklog", 12)]).then(() => (rebuilt = true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(rebuilt).toBe(false);
    finish();
    await Promise.all([firing, rebuild]);
    expect(rebuilt).toBe(true);
  });

  it("does not start a run a tick picked before the rebuild", async () => {
    const worklog = task("system.worklog");
    boot([worklog]);
    await reconcileSystemTasks([worklog]);
    const picked = created.registered.get("system.worklog");
    await reconcileSystemTasks([task("system.worklog", 12)]);
    expect(picked).toBeDefined();
    // A window after boot, or core's own start-up gate would hide a missing generation check.
    await picked?.run({ taskId: "system.worklog", now: new Date(Date.now() + HOUR_MS) });
    expect(worklog.run).not.toHaveBeenCalled();
  });

  it("removes what did register when the adapter fails part-way, so the next rebuild does not collide", async () => {
    const manager = boot([]);
    await reconcileSystemTasks([task("system.a"), task("system.a")]); // the second registration throws
    expect(registered(manager)).toEqual(["system.a"]);
    await reconcileSystemTasks([task("system.a"), task("system.b")]);
    expect(registered(manager)).toEqual(["system.a", "system.b"]);
  });
});

// A failed reload has already unregistered the system tasks, while core keeps the list of its last
// successful init — so the route must not report that list as what is registered.
describe("GET /api/scheduler/tasks around a reload that failed", () => {
  const listed = async (workspace: string): Promise<unknown> => {
    const app = express();
    mountSchedulerRoutes(app, { workspace });
    return (await appRequest(app)("/api/scheduler/tasks")).json();
  };

  // A first load runs its catch-up before core registers anything, and core lists the tasks from the
  // start of it: the route must keep showing them for that whole time, not wait for the load to end.
  it("lists the system tasks while a boot catch-up is still running", async () => {
    let finish = () => {};
    const worklog = { ...task("system.worklog"), missedRunPolicy: MISSED_RUN_POLICIES.runOnce };
    worklog.run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const workspace = mkdtempSync(path.join(tmpdir(), "mt-reconcile-"));
    dirs.push(workspace);
    const statePath = path.join(hostStateRoot(workspace, workspace), "config", "scheduler", "state.json");
    mkdirSync(path.dirname(statePath), { recursive: true });
    const threeHoursAgo = new Date(Date.now() - 3 * HOUR_MS).toISOString();
    writeFileSync(statePath, JSON.stringify({ [worklog.id]: { taskId: worklog.id, lastRunAt: threeHoursAgo, totalRuns: 1 } }));

    initUserTaskScheduler({ workspace, spawnChat: () => "session", systemTasks: [worklog], home: workspace });
    await vi.waitFor(() => expect(worklog.run).toHaveBeenCalled());
    expect(await listed(workspace)).toEqual({ tasks: [expect.objectContaining({ id: worklog.id, origin: "system" })] });

    finish();
    await reconcileSystemTasks([worklog]);
  });

  it("reports no system task while the state cannot be loaded, and the set again once it can", async () => {
    boot([task("system.a")]);
    await reconcileSystemTasks([task("system.a")]);
    const workspace = dirs[dirs.length - 1];
    expect(await listed(workspace)).toEqual({ tasks: [expect.objectContaining({ id: "system.a", origin: "system" })] });

    const statePath = path.join(hostStateRoot(workspace, workspace), "config", "scheduler", "state.json");
    writeFileSync(statePath, "{");
    await reconcileSystemTasks([task("system.a")]);
    expect(await listed(workspace)).toEqual({ tasks: [] });

    rmSync(statePath);
    await reconcileSystemTasks([task("system.a")]);
    expect(await listed(workspace)).toEqual({ tasks: [expect.objectContaining({ id: "system.a", origin: "system" })] });
  });
});
