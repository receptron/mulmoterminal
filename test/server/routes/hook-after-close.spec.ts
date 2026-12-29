// @vitest-environment node
//
// A hook sent before its session was closed and heard after it (#4396): through the real route, lifecycle and
// registration. tmux, the kill and the push are stood in for.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { fakePtyEntry } from "../../helpers/fakePtyEntry";

const { notifyTaskFinished, latestUserPrompt } = vi.hoisted(() => ({
  notifyTaskFinished: vi.fn(async () => {}),
  latestUserPrompt: vi.fn<() => Promise<string | null>>(async () => null),
}));
vi.mock("../../../server/infra/process/tmux.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/infra/process/tmux.js")>()),
  tmuxKill: vi.fn(() => "ended"),
  tmuxClearStartupMark: vi.fn(async () => {}),
}));
// Its escalation would signal the process the spec runs in.
vi.mock("../../../server/session/pty/pty-kill.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/pty/pty-kill.js")>()),
  killPty: vi.fn(),
}));
vi.mock("../../../server/session/activity/task-push.js", () => ({ notifyTaskFinished }));
vi.mock("../../../server/session/session-reads.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/session-reads.js")>()),
  latestUserPrompt,
}));

const { mountHookRoute } = await import("../../../server/routes/hook-routes");
const { endTmuxSession } = await import("../../../server/infra/process/tmux-routes");
const { tmuxKill } = await import("../../../server/infra/process/tmux.js");
const { createSessionLifecycle } = await import("../../../server/session/lifecycle");
const { registerPty } = await import("../../../server/session/pty/pty-register");
const { forgetJustEnded } = await import("../../../server/session/just-ended");
const { openDialogsOf } = await import("../../../server/session/activity/dialog-record");
const { activity, lastPrompts, ptys } = await import("../../../server/session/registry");

const ID = "44444444-4396-4555-8666-777777777777";
const nothing = vi.fn();
const publish = vi.fn();
const lifecycle = createSessionLifecycle({
  publish,
  forgetTitle: nothing,
  sessionActivityPublisher: { publish: nothing, forget: nothing },
  workPhaseOf: () => null,
  forgetWorkPhase: nothing,
  forgetTerminalSize: nothing,
  forgetPaneMode: nothing,
});
const recordToolCallStart = vi.fn(async () => {});
const recordToolCallEnd = vi.fn(async () => {});
const publishFileWrite = vi.fn();
const app = express();
app.use(express.json());
mountHookRoute(app, {
  ...lifecycle,
  forgetTitle: nothing,
  noteTitleTurn: nothing,
  noteWorkPhase: nothing,
  maybeGenerateTitle: vi.fn(async () => {}),
  recordToolCallStart,
  recordToolCallEnd,
  publishDirConfig: nothing,
  publishFileWrite,
  publishPromptSubmitted: nothing,
  publishQuestion: nothing,
  uiPort: "34567",
});
const call = routeCall(app);
const post = async (body: Record<string, unknown>) => {
  const res = await call("/api/hook", jsonPost({ session_id: ID, ...body }, { "x-mt-session": ID }));
  expect(res.status).toBe(200);
};

const IDLE = { hook_event_name: "Notification", notification_type: "idle_prompt", message: "waiting" };
const PERMISSION = { hook_event_name: "Notification", notification_type: "permission_prompt", message: "allow?" };
const STOP = { hook_event_name: "Stop", last_assistant_message: "done" };
const EDITED = { hook_event_name: "PostToolUse", tool_name: "Write", tool_use_id: "t1", tool_input: { file_path: "/w/a.ts" }, cwd: "/w" };
const LATE: [string, Record<string, unknown>][] = [
  ["idle prompt", IDLE],
  ["permission prompt", PERMISSION],
  ["Stop", STOP],
  ["PostToolUse", EDITED],
  ["PreToolUse", { ...EDITED, hook_event_name: "PreToolUse" }],
  ["UserPromptSubmit", { hook_event_name: "UserPromptSubmit", prompt: "go" }],
];

const open = (tmux: boolean) => registerPty(ID, fakePtyEntry({ tmux }));
/** A turn that ended and was looked at: what a close then forgets. */
const turnSeen = async () => {
  await post({ hook_event_name: "UserPromptSubmit", prompt: "go" });
  await post(STOP);
  lifecycle.setWaiting(ID, false);
};
const forgetCalls = () =>
  [publish, notifyTaskFinished, latestUserPrompt, recordToolCallStart, recordToolCallEnd, publishFileWrite].forEach((spy) => spy.mockClear());
const expectNothing = () => {
  expect(activity.has(ID)).toBe(false);
  expect(openDialogsOf(ID)).toEqual([]);
  expect(lastPrompts.has(ID)).toBe(false);
  expect(publish).not.toHaveBeenCalled();
  expect(notifyTaskFinished).not.toHaveBeenCalled();
};

beforeEach(async () => {
  open(true);
  await turnSeen();
  forgetCalls();
});
afterEach(() => {
  vi.mocked(tmuxKill).mockReturnValue("ended");
  lifecycle.cancelReap(ID);
  ptys.delete(ID);
  activity.delete(ID);
  lastPrompts.delete(ID);
  forgetJustEnded(ID);
});

describe("a hook that comes after its session was closed", () => {
  describe.each([true, false])("under tmux: %s", (tmux) => {
    it.each(LATE)("leaves no mark, no record and no push: %s", async (_name, hook) => {
      open(tmux);
      lifecycle.reap(ID);
      expect(activity.has(ID)).toBe(false);
      forgetCalls();
      await post(hook);
      expectNothing();
    });
  });

  it("still closes the tool call, and tells of the file it wrote", async () => {
    lifecycle.reap(ID);
    await post(EDITED);
    expect(recordToolCallEnd).toHaveBeenCalledTimes(1);
    expect(publishFileWrite).toHaveBeenCalledWith("/w/a.ts");
    await post({ ...EDITED, hook_event_name: "PreToolUse" });
    expect(recordToolCallStart).not.toHaveBeenCalled();
  });

  it("counts for nothing when the close comes while it is being handled", async () => {
    let answer: (prompt: string | null) => void = () => {};
    latestUserPrompt.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    lastPrompts.delete(ID);
    const heard = post({ hook_event_name: "UserPromptSubmit", prompt: "go", cwd: "/w" });
    await vi.waitFor(() => expect(latestUserPrompt).toHaveBeenCalled());
    lifecycle.reap(ID);
    forgetCalls();
    answer("before");
    await heard;
    expectNothing();
  });

  it("counts for nothing either when the session had no terminal here", async () => {
    ptys.delete(ID);
    activity.delete(ID);
    lastPrompts.delete(ID);
    const isHeld = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    const deps = {
      reapSession: lifecycle.reap,
      hasTmux: isHeld,
      killTmux: () => true,
      requestCellClose: () => nothing,
      markPlaced: nothing,
      rememberClosed: nothing,
      forgetQuestion: nothing,
      announceCellClose: nothing,
      heldSessionIds: async () => [],
    };
    expect(endTmuxSession(deps, ID, "stop").wasKilled).toBe(true);
    await post(IDLE);
    expectNothing();
  });
});

describe("a hook that still counts", () => {
  const told = () => ({ waiting: activity.get(ID)?.waiting, pushes: notifyTaskFinished.mock.calls.length });
  const WAITING = { waiting: true, pushes: 1 };

  it("is one of a session a restart left in tmux", async () => {
    ptys.delete(ID);
    await post(IDLE);
    expect(told()).toEqual(WAITING);
  });

  it("is one of a session tmux could not end", async () => {
    vi.mocked(tmuxKill).mockReturnValue("unknown");
    lifecycle.reap(ID);
    await post(IDLE);
    expect(told()).toEqual(WAITING);
  });

  it("is one of a session opened again under the same id", async () => {
    lifecycle.reap(ID);
    open(true);
    await post(IDLE);
    expect(told()).toEqual(WAITING);
  });
});
