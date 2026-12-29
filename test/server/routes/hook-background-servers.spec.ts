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
const { endLeftoversOfOldProcess, forgetLeftovers, settleAtIdleNudge, watchLeftovers } = await import("../../../server/session/activity/turn-leftovers");
const { buildActivitySnapshot, parseActivityState } = await import("../../../server/session/activity/activity-state");
const { forgetClearedTranscript, forkedFromOf } = await import("../../../server/session/transcript/cleared-transcripts");
const { activityStatus } = await import("../../../src/components/attentionStatus");
const { notifyKindOf } = await import("../../../src/composables/notifyKind");
type ActivityState = import("../../../src/composables/notifyKind").ActivityState;
type Activity = import("../../../server/session/types").Activity;

const ID = "44444444-4444-4555-8666-777777777777";
// The id Claude Code gives itself after a move, or a spare of its own.
const OTHER = "55555555-4444-4555-8666-777777777777";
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
  publishPromptSubmitted: vi.fn(),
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
/** What a restart leaves: the record as the file gives it back, and nothing else. */
const restart = () => {
  forgetLeftovers(ID);
  const [restored] = parseActivityState(JSON.parse(JSON.stringify(buildActivitySnapshot([...activity], () => false))), (id) => id === ID);
  if (restored) activity.set(ID, restored);
};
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
afterEach(async () => {
  await forgetClearedTranscript(ID);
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

  // Claude Code's background spare posts a "startup" of its own under the cell's session.
  it.each<[string, string[]]>([
    ["clear", []],
    ["compact", ["finished"]],
    ["startup", ["finished"]],
    ["fork", ["finished"]],
    ["fork, then back", ["finished"]],
    ["resume of another", []],
  ])("tells of the turn unless the session moved to another conversation: %s", async (how, told) => {
    const move = (source: string, session_id: string) => post({ hook_event_name: "SessionStart", source, session_id });
    for (const unread of [false, true]) {
      await forgetClearedTranscript(ID);
      deps.setWaiting(ID, unread, "Stop");
      heard.length = 0;
      let answer: (verdicts: ShellVerdicts) => void = () => {};
      lookAtShells.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      await prompt();
      await stop([SHELL]);
      await move(how.split(/,? /)[0] ?? "", OTHER);
      expect(forkedFromOf(ID)).toBe(how.startsWith("fork") ? ID : undefined);
      if (how === "fork, then back") await move("resume", ID);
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
    ["StopFailure", { agent_id: "a1" }],
  ])("starts no look, whatever list it carries: %s", async (hook_event_name, over) => {
    await post({ hook_event_name, background_tasks: [SHELL], ...over });
    await settled();
    expect(lookAtShells).not.toHaveBeenCalled();
    expect([status(), heard, pushes()]).toEqual(["working", [], []]);
  });

  it.each(["Stop", "StopFailure"])("leaves the look at what the main agent left alone: a subagent's %s", async (hook_event_name) => {
    let answer: (verdicts: ShellVerdicts) => void = () => {};
    lookAtShells.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await stop([SHELL]);
    await post({ hook_event_name, agent_id: "a1", background_tasks: [] });
    expect([status(), heard, pushes()]).toEqual(["working", [], []]);
    answer(SERVER);
    await settled();
    expect([status(), heard, pushes()]).toEqual(["done", ["finished"], ["finished"]]);
  });
});

describe("a server that is slow to start", () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ["a few seconds", 3_000],
    ["a minute and a half", 90_000],
    ["four minutes", 240_000],
  ])("is found when it is up after %s, with no hook to say so", async (_what, upAfterMs) => {
    vi.useFakeTimers();
    let isUp = false;
    lookAtShells.mockImplementation(async () => (isUp ? SERVER : WORK));
    const push = vi.fn();
    deps.setBackground(ID, 1, "Stop");
    const watched = watchLeftovers(deps, ID, { tasks: { shells: ["b1"], others: 0 }, push });
    await vi.advanceTimersByTimeAsync(upAfterMs);
    expect(push).not.toHaveBeenCalled();
    isUp = true;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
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
    ["Stop, then /clear", "idle", []],
    ["/clear after the start", "idle", []],
  ])("is so for a turn that ended before this server started, unless it is no news: %s", async (how, shown, told) => {
    const event = how === "StopFailure" ? how : "Stop";
    await post({ hook_event_name: event, background_tasks: [AGENT] });
    const move = () => post({ hook_event_name: "SessionStart", source: "clear", session_id: OTHER });
    if (how === "Stop, then /clear") await move();
    restart();
    if (how === "/clear after the start") await move();
    await nudge();
    await settled();
    expect(status()).toBe(shown);
    expect(heard).toEqual(told);
    expect(pushes()).toEqual(told);
    expect(lookAtShells).not.toHaveBeenCalled();
  });

  it("is not told of by a nudge that comes while the next prompt is being taken in", async () => {
    await stop([AGENT]);
    restart();
    const push = vi.fn();
    deps.publishPromptSubmitted.mockImplementationOnce(() => void settleAtIdleNudge(deps, ID, push));
    await prompt();
    await settled();
    expect(deps.publishPromptSubmitted).toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect([status(), heard]).toEqual(["working", []]);
  });

  it.each<[string, boolean, boolean]>([
    ["unseen", false, false],
    ["watched", true, false],
    ["with an unread turn before", false, true],
  ])("is not told of again after a Stop that gives no list, which told of the turn itself: a cell %s", async (_what, active, unread) => {
    ptys.set(ID, fakePtyEntry({ active }));
    await stop([SHELL]);
    if (unread) deps.setWaiting(ID, true, "Stop");
    heard.length = 0;
    await prompt();
    await post({ hook_event_name: "Stop" });
    expect(now()).toMatchObject({ background: 0, unawaited: 1 });
    await nudge();
    await settled();
    expect(heard).toEqual(["finished"]);
    expect(pushes()).toEqual(["finished"]);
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
    const before = { working: false, waiting: true, event: "Stop", announced: false, background: 1 };
    activity.set(ID, { waiting: true, event: "Stop", background: 1, unawaited: 1 });
    endLeftoversOfOldProcess(ID);
    expect(now()).toEqual({ waiting: true, event: "LeftoversDropped", background: 0, unawaited: 0, resultPending: false });
    expect(notifyKindOf(new Map([[ID, before]]), { id: ID, ...now() })).toBeNull();
  });
});
