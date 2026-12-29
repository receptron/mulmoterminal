// @vitest-environment node
//
// What a cell shows after a turn that left something running (#4386), from the hooks Claude Code posts through the real route,
// with the server's own transitions and the client's own status and beep. lifecycle.spec.ts covers what the lifecycle adds.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import express from "express";
import type { ShellVerdicts } from "../../../server/session/activity/background-servers";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { fakePtyEntry } from "../../helpers/fakePtyEntry";

const { lookAtShells, notifyTaskFinished } = vi.hoisted(() => ({
  lookAtShells: vi.fn<(ids: readonly string[]) => Promise<ShellVerdicts>>(),
  notifyTaskFinished: vi.fn(async () => {}),
}));
vi.mock("../../../server/session/activity/look-at-shells.js", () => ({ lookAtShells }));
vi.mock("../../../server/session/activity/task-push.js", () => ({ notifyTaskFinished }));

const { mountHookRoute } = await import("../../../server/routes/hook-routes");
const { activity, ptys } = await import("../../../server/session/registry");
const { nextActivity, nextBackgroundActivity, nextDialogActivity } = await import("../../../server/session/activity/activity-transition");
const { endLeftoversOfOldProcess, forgetLeftovers, LOOK_AFTER_MS, watchLeftovers } = await import("../../../server/session/activity/turn-leftovers");
const { activityStatus } = await import("../../../src/components/attentionStatus");
const { notifyKindOf } = await import("../../../src/composables/notifyKind");
type ActivityState = import("../../../src/composables/notifyKind").ActivityState;
type Activity = import("../../../server/session/types").Activity;

const ID = "44444444-4444-4555-8666-777777777777";
const heard: string[] = [];
const seen = new Map<string, ActivityState>();

const store = (next: Activity | null) => {
  if (!next) return;
  activity.set(ID, next);
  const kind = notifyKindOf(seen, { id: ID, ...next });
  if (kind) heard.push(kind);
};
const now = () => activity.get(ID);
const nothing = vi.fn();
const deps = {
  setWorking: (_id: string, working: boolean, event?: string) => store(nextActivity(now(), { working }, event, 1)),
  setWaiting: (_id: string, waiting: boolean, event?: string) => store(nextActivity(now(), { waiting }, event, 1)),
  raiseDialog: () => store(nextDialogActivity(now(), 1)),
  setBackground: (_id: string, count: number, event?: string, unawaited?: number) => store(nextBackgroundActivity(now(), count, event, 1, unawaited)),
  publishActivity: nothing,
  forgetTitle: nothing,
  noteTitleTurn: nothing,
  noteWorkPhase: nothing,
  maybeGenerateTitle: vi.fn(async () => {}),
  recordToolCallStart: vi.fn(async () => {}),
  recordToolCallEnd: vi.fn(async () => {}),
  publishDirConfig: nothing,
  publishFileWrite: nothing,
  publishPromptSubmitted: nothing,
  publishQuestion: nothing,
  uiPort: "34567",
};

const app = express();
app.use(express.json());
mountHookRoute(app, deps);
const call = routeCall(app);
const post = async (body: Record<string, unknown>) => {
  const res = await call("/api/hook", jsonPost({ session_id: ID, ...body }, { "x-mt-session": ID }));
  expect(res.status).toBe(200);
};

const SHELL = { id: "b1", type: "shell", status: "running" };
const AGENT = { id: "a1", type: "subagent", status: "running" };
const prompt = () => post({ hook_event_name: "UserPromptSubmit", prompt: "go" });
const stop = (tasks: unknown[], over: Record<string, unknown> = {}) =>
  post({ hook_event_name: "Stop", background_tasks: tasks, last_assistant_message: "started it", ...over });
const nudge = () => post({ hook_event_name: "Notification", notification_type: "idle_prompt", message: "Claude is waiting for your input" });
const status = () => activityStatus(now()?.working ?? false, now()?.waiting ?? false, now()?.event, now()?.background ?? 0);
const pushes = () => notifyTaskFinished.mock.calls.map((args: unknown[]) => args[1]);
const settled = () => new Promise((resolve) => setImmediate(resolve));

const WORK = { servers: 0, work: 1, unknown: 0 };
const SERVER = { servers: 1, work: 0, unknown: 0 };
const UNKNOWN = { servers: 0, work: 0, unknown: 1 };

beforeEach(async () => {
  ptys.set(ID, fakePtyEntry());
  seen.set(ID, { working: false, waiting: false, event: null, announced: false });
  heard.length = 0;
  notifyTaskFinished.mockClear();
  lookAtShells.mockReset();
  await prompt();
});
afterEach(() => {
  forgetLeftovers(ID);
  ptys.delete(ID);
  activity.delete(ID);
});

describe("work the agent waits for", () => {
  it("stays in the background over the idle nudge, with no sound and no push, until its own turn ends", async () => {
    lookAtShells.mockResolvedValue(WORK);
    await stop([SHELL]);
    await settled();
    await nudge();
    await settled();
    expect(status()).toBe("working");
    expect(heard).toEqual([]);
    expect(pushes()).toEqual([]);

    await prompt();
    await stop([]);
    expect(status()).toBe("done");
    expect(heard).toEqual(["finished"]);
    expect(pushes()).toEqual(["finished"]);
  });

  it("is waited for beside a server, and a subagent is work without looking", async () => {
    lookAtShells.mockResolvedValue({ servers: 1, work: 1, unknown: 0 });
    await stop([SHELL, { ...SHELL, id: "b2" }]);
    await nudge();
    await settled();
    expect(status()).toBe("working");

    lookAtShells.mockResolvedValue(SERVER);
    await prompt();
    await stop([SHELL, AGENT]);
    await nudge();
    await settled();
    expect(status()).toBe("working");
  });

  it("does not hold back a permission prompt", async () => {
    lookAtShells.mockResolvedValue(WORK);
    await stop([SHELL]);
    await post({ hook_event_name: "Notification", notification_type: "permission_prompt", message: "allow?" });
    expect(status()).toBe("blocked");
    expect(pushes()).toEqual(["waiting"]);
  });
});

describe("a server left running", () => {
  beforeEach(() => lookAtShells.mockResolvedValue(SERVER));

  it("is done when the turn ends, once, and kept on record", async () => {
    await stop([SHELL]);
    await settled();
    expect(status()).toBe("done");
    expect(now()).toMatchObject({ background: 0, unawaited: 1 });
    expect(heard).toEqual(["finished"]);
    expect(notifyTaskFinished.mock.calls).toEqual([[ID, "finished", { message: "", reply: "started it" }, "34567"]]);
  });

  it("is done again after every later turn", async () => {
    await stop([SHELL]);
    await settled();
    await prompt();
    await stop([SHELL]);
    await settled();
    expect(status()).toBe("done");
    expect(pushes()).toEqual(["finished", "finished"]);
  });

  it("sounds in the cell being watched too, without marking it", async () => {
    ptys.set(ID, fakePtyEntry({ active: true }));
    await stop([SHELL]);
    await settled();
    expect(status()).toBe("idle");
    expect(heard).toEqual(["finished"]);
  });

  it("does not touch the turn that began while it was being looked at", async () => {
    let answer: (verdicts: ShellVerdicts) => void = () => {};
    lookAtShells.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await stop([SHELL]);
    await prompt();
    answer(SERVER);
    await settled();
    expect(status()).toBe("working");
    expect(now()?.unawaited).toBe(0);
    expect(heard).toEqual([]);
  });

  it("leaves a failed turn unmarked", async () => {
    await stop([SHELL], { hook_event_name: "StopFailure" });
    await settled();
    expect(now()).toMatchObject({ background: 0, unawaited: 1 });
    expect(status()).toBe("idle");
    expect(pushes()).toEqual([]);
    expect(heard).toEqual([]);
    await nudge();
    await settled();
    expect(status()).toBe("idle");
    expect(heard).toEqual([]);
  });

  it.each([false, true])("is not told of again by the idle nudge (active: %s)", async (active) => {
    ptys.set(ID, fakePtyEntry({ active }));
    await stop([SHELL]);
    await settled();
    deps.setWaiting(ID, false);
    ptys.set(ID, fakePtyEntry());
    await nudge();
    await settled();
    expect(status()).toBe("idle");
    expect(heard).toEqual(["finished"]);
    expect(pushes()).toEqual(["finished"]);
  });

  it("gives way to a dialog that opened while it was being looked at", async () => {
    let answer: (verdicts: ShellVerdicts) => void = () => {};
    lookAtShells.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await stop([SHELL]);
    await post({ hook_event_name: "Notification", notification_type: "permission_prompt", message: "allow?" });
    answer(SERVER);
    await settled();
    expect(status()).toBe("blocked");
    expect(now()).toMatchObject({ background: 0, unawaited: 1 });
    expect(heard).toEqual(["waiting"]);
    expect(pushes()).toEqual(["waiting"]);
  });

  it("says nothing of the turn once /clear moved the session on, and does over a compaction", async () => {
    for (const [source, told] of [
      ["clear", []],
      ["compact", ["finished"]],
    ] as const) {
      heard.length = 0;
      let answer: (verdicts: ShellVerdicts) => void = () => {};
      lookAtShells.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      await prompt();
      await stop([SHELL]);
      await post({ hook_event_name: "SessionStart", source });
      answer(SERVER);
      await settled();
      expect(now()).toMatchObject({ working: false, background: 0, unawaited: 1 });
      expect(heard).toEqual(told);
    }
  });
});

describe("a hook that did not end the main agent's turn", () => {
  it.each([
    ["PostToolUse", {}],
    ["Notification", { notification_type: "agent_completed" }],
    ["Stop", { agent_id: "a1" }],
  ])("starts no look, whatever list it carries: %s", async (hook_event_name, over) => {
    await post({ hook_event_name, background_tasks: [SHELL], ...over });
    await settled();
    expect(lookAtShells).not.toHaveBeenCalled();
  });
});

describe("a server that is slow to start", () => {
  afterEach(() => vi.useRealTimers());

  it.each(LOOK_AFTER_MS.map((ms, looks) => [ms, looks]))("is found by the look after %i ms", async (ms, looksBefore) => {
    vi.useFakeTimers();
    Array.from({ length: looksBefore }).forEach(() => lookAtShells.mockResolvedValueOnce(WORK));
    lookAtShells.mockResolvedValue(SERVER);
    const push = vi.fn();
    const watched = watchLeftovers(deps, ID, { tasks: { shells: ["b1"], others: 0 }, hasResult: true, push });
    await vi.advanceTimersByTimeAsync(Math.max(0, ms - 1));
    expect(push).toHaveBeenCalledTimes(ms === 0 ? 1 : 0);
    await vi.advanceTimersByTimeAsync(1);
    await watched;
    expect(push).toHaveBeenCalledTimes(1);
  });
});

describe("what cannot be told", () => {
  beforeEach(() => lookAtShells.mockResolvedValue(UNKNOWN));

  it.each([false, true])("waits for the idle nudge, then is done for good, told once (active: %s)", async (active) => {
    ptys.set(ID, fakePtyEntry({ active }));
    await stop([SHELL]);
    await settled();
    expect(status()).toBe("working");
    await nudge();
    await settled();
    expect(status()).toBe(active ? "idle" : "done");
    expect(now()).toMatchObject({ background: 0, unawaited: 1 });
    deps.setWaiting(ID, false);
    await nudge();
    await settled();
    expect(status()).toBe("idle");
    expect(heard).toEqual(["finished"]);
    expect(pushes()).toEqual(["finished"]);
  });

  it("shares the look under way with every nudge that comes meanwhile", async () => {
    let answer: (verdicts: ShellVerdicts) => void = () => {};
    lookAtShells.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await stop([SHELL]);
    await nudge();
    await nudge();
    answer(UNKNOWN);
    await settled();
    expect(lookAtShells).toHaveBeenCalledTimes(1);
    expect(status()).toBe("done");
    expect(pushes()).toEqual(["finished"]);
  });

  it("is so of a shell without an id, but not beside a subagent", async () => {
    await stop([{ type: "shell", status: "running" }]);
    await nudge();
    await settled();
    expect(status()).toBe("done");
    await prompt();
    await stop([{ type: "shell", status: "running" }, AGENT]);
    await nudge();
    await settled();
    expect(now()?.background).toBe(2);
  });

  it.each([
    ["Stop", "done", ["finished"]],
    ["StopFailure", "idle", []],
  ])("is so for a turn that ended before this server started, by %s", async (event, shown, told) => {
    activity.set(ID, { working: false, waiting: false, event, background: 1 });
    seen.set(ID, { working: false, waiting: false, event, announced: false, background: 1 });
    await nudge();
    await settled();
    expect(status()).toBe(shown);
    expect(heard).toEqual(told);
    expect(pushes()).toEqual(told);
    expect(lookAtShells).not.toHaveBeenCalled();
  });

  it("is not settled by a nudge that comes late, in the next turn", async () => {
    await stop([SHELL]);
    await prompt();
    await nudge();
    await settled();
    expect(status()).toBe("working");
    expect(now()?.working).toBe(true);
    expect(pushes()).toEqual([]);
  });
});

describe("a new process under the same id", () => {
  it("starts from no tasks, and keeps the unread mark", () => {
    activity.set(ID, { waiting: true, event: "Stop", background: 1, unawaited: 1 });
    endLeftoversOfOldProcess(ID);
    expect(now()).toEqual({ waiting: true, event: "Stop", background: 0, unawaited: 0 });
  });
});
