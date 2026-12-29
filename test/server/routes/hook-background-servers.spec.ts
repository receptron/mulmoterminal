// @vitest-environment node
//
// What a cell shows after a turn that left something running (#4386), from the hooks Claude Code posts through the real route and
// lifecycle. Only the look at the machine and the phone are stood in for.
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
const { forgetLeftovers, LOOK_AFTER_MS } = await import("../../../server/session/activity/turn-leftovers");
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
  setBackground: (_id: string, count: number, event?: string, servers?: number) => store(nextBackgroundActivity(now(), count, event, 1, servers)),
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
    expect(now()).toMatchObject({ background: 0, servers: 1 });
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
    expect(now()?.servers).toBe(0);
    expect(heard).toEqual([]);
  });

  it("leaves a failed turn unmarked", async () => {
    await stop([SHELL], { hook_event_name: "StopFailure" });
    await settled();
    expect(now()).toMatchObject({ background: 0, servers: 1 });
    expect(status()).toBe("idle");
    expect(pushes()).toEqual([]);
  });
});

describe("a server that is slow to start", () => {
  afterEach(() => vi.useRealTimers());

  it("is found by a later look", async () => {
    const { watchLeftovers } = await import("../../../server/session/activity/turn-leftovers");
    vi.useFakeTimers();
    lookAtShells.mockResolvedValueOnce(WORK).mockResolvedValue(SERVER);
    const push = vi.fn();
    const watched = watchLeftovers(deps, ID, { tasks: { shells: ["b1"], others: 0 }, hasResult: true, push });
    await vi.advanceTimersByTimeAsync(0);
    expect(push).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(LOOK_AFTER_MS[1] ?? 0);
    await watched;
    expect(push).toHaveBeenCalledTimes(1);
  });
});

describe("what cannot be told", () => {
  it("waits for the idle nudge, then is done rather than needing input", async () => {
    lookAtShells.mockResolvedValue(UNKNOWN);
    await stop([SHELL]);
    await settled();
    expect(status()).toBe("working");
    await nudge();
    await settled();
    expect(status()).toBe("done");
    expect(now()?.background).toBe(1);
    expect(heard).toEqual(["finished"]);
    expect(pushes()).toEqual(["finished"]);
  });

  it("is so for a turn that ended before this server started", async () => {
    activity.set(ID, { working: false, waiting: false, event: "Stop", background: 1 });
    await nudge();
    await settled();
    expect(status()).toBe("done");
    expect(lookAtShells).not.toHaveBeenCalled();
  });
});
