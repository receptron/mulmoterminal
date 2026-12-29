// @vitest-environment node
//
// A hook sent before its session was closed and heard after it (#4396): through the real route, lifecycle and
// registration. tmux, the kill and the push are stood in for.
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import path from "node:path";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { fakePtyEntry } from "../../helpers/fakePtyEntry";

const { notifyTaskFinished, latestUserPrompt, failPendingTranslation } = vi.hoisted(() => ({
  failPendingTranslation: vi.fn(),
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
vi.mock("../../../server/session/scheduled/translation-worker.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/scheduled/translation-worker.js")>()),
  failPendingTranslation,
}));
vi.mock("../../../server/session/session-reads.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/session-reads.js")>()),
  latestUserPrompt,
}));

const { mountHookRoute } = await import("../../../server/routes/hook-routes");
const { endTmuxSession } = await import("../../../server/infra/process/tmux-routes");
const { tmuxKill } = await import("../../../server/infra/process/tmux.js");
const { createSessionLifecycle } = await import("../../../server/session/lifecycle");
const { registerClaudeCompletionHook, unregisterCompletionHook } = await import("../../../server/session/activity/completion-hooks");
const { noteRestoredWorking, restoredWorkingAt } = await import("../../../server/session/activity/restored-working");
const { registerPty } = await import("../../../server/session/pty/pty-register");
const { endOrphan } = await import("../../../server/session/end-orphan");
const { clearedClaudeIdOf, forgetClearedTranscript } = await import("../../../server/session/transcript/cleared-transcripts");
const { forgetJustEnded } = await import("../../../server/session/just-ended");
const { openDialogsOf } = await import("../../../server/session/activity/dialog-record");
const { activity, claudeSessionIds, lastPrompts, ptys } = await import("../../../server/session/registry");

const ID = "44444444-4396-4555-8666-777777777777";
// The conversation a `/clear` moves to.
const NEXT = "55555555-4396-4555-8666-777777777777";
const nothing = vi.fn();
const publish = vi.fn();
const publishToPhone = vi.fn();
const lifecycle = createSessionLifecycle({
  publish,
  forgetTitle: nothing,
  sessionActivityPublisher: { publish: publishToPhone, forget: nothing },
  workPhaseOf: () => null,
  forgetWorkPhase: nothing,
  forgetTerminalSize: nothing,
  forgetPaneMode: nothing,
});
const recordToolCallStart = vi.fn(async () => {});
const recordToolCallEnd = vi.fn(async () => {});
const publishFileWrite = vi.fn();
const noteTitleTurn = vi.fn();
const forgetTitle = vi.fn();
const publishPromptSubmitted = vi.fn();
const publishQuestion = vi.fn();
const app = express();
app.use(express.json());
mountHookRoute(app, {
  ...lifecycle,
  forgetTitle,
  noteTitleTurn,
  noteWorkPhase: nothing,
  maybeGenerateTitle: vi.fn(async () => {}),
  recordToolCallStart,
  recordToolCallEnd,
  publishDirConfig: nothing,
  publishFileWrite,
  publishPromptSubmitted,
  publishQuestion,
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
const SPIES = [
  publish,
  publishToPhone,
  notifyTaskFinished,
  latestUserPrompt,
  recordToolCallStart,
  recordToolCallEnd,
  publishFileWrite,
  noteTitleTurn,
  publishPromptSubmitted,
  publishQuestion,
];
const forgetCalls = () => SPIES.forEach((spy) => spy.mockClear());
const expectNothing = () => {
  expect(activity.has(ID)).toBe(false);
  expect(openDialogsOf(ID)).toEqual([]);
  expect(lastPrompts.has(ID)).toBe(false);
  expect(publish).not.toHaveBeenCalled();
  expect(publishToPhone).not.toHaveBeenCalled();
  expect(notifyTaskFinished).not.toHaveBeenCalled();
  expect(noteTitleTurn).not.toHaveBeenCalled();
  expect(publishPromptSubmitted).not.toHaveBeenCalled();
};

beforeEach(async () => {
  open(true);
  await turnSeen();
  forgetCalls();
});
afterEach(async () => {
  await forgetClearedTranscript(ID);
  vi.mocked(tmuxKill).mockReturnValue("ended");
  lifecycle.cancelReap(ID);
  ptys.delete(ID);
  activity.delete(ID);
  lastPrompts.delete(ID);
  claudeSessionIds.delete(ID);
  unregisterCompletionHook(ID);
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

  it("leaves nothing either when tmux held the session no more", async () => {
    vi.mocked(tmuxKill).mockReturnValue("absent");
    expect(lifecycle.reap(ID)).toBe(false);
    forgetCalls();
    await post(IDLE);
    expectNothing();
  });

  it.each(["Stop", "StopFailure"])("ends the turn that was running at the close, and says no more: %s", async (event) => {
    await post({ hook_event_name: "UserPromptSubmit", prompt: "go" });
    lifecycle.reap(ID);
    expect(activity.get(ID)?.working).toBe(true);
    forgetCalls();
    await post({ ...STOP, hook_event_name: event });
    expect(activity.get(ID)).toMatchObject({ working: false });
    expect(activity.get(ID)?.waiting ?? false).toBe(false);
    expect([publish, publishToPhone, notifyTaskFinished].flatMap((spy) => spy.mock.calls)).toEqual([]);
  });

  it("keeps the unread mark of a turn that ends late, and does not bring its row back", async () => {
    await post({ hook_event_name: "UserPromptSubmit", prompt: "go" });
    await post(PERMISSION);
    lifecycle.setBackground(ID, 1);
    lifecycle.reap(ID);
    expect(activity.get(ID)).toMatchObject({ working: true, waiting: true });
    forgetCalls();
    await post(STOP);
    expect(activity.get(ID)).toMatchObject({ working: false, waiting: true, background: 0, event: "Stop" });
    expect([publish, publishToPhone, notifyTaskFinished].flatMap((spy) => spy.mock.calls)).toEqual([]);
  });

  it("still says which conversation the next start resumes", async () => {
    lifecycle.reap(ID);
    forgetCalls();
    await post({ hook_event_name: "SessionStart", source: "clear", session_id: NEXT });
    expect(clearedClaudeIdOf(ID)).toBe(NEXT);
    expectNothing();
  });

  it("shows nothing of a move it was closed in", async () => {
    let answer: (prompt: string | null) => void = () => {};
    latestUserPrompt.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const heard = post({ hook_event_name: "SessionStart", source: "resume", session_id: NEXT, cwd: "/w" });
    await vi.waitFor(() => expect(latestUserPrompt).toHaveBeenCalled());
    lifecycle.reap(ID);
    forgetCalls();
    answer("theirs");
    await heard;
    expect(clearedClaudeIdOf(ID)).toBe(NEXT);
    expectNothing();
  });

  it("offers no question it was closed on", async () => {
    let recorded: () => void = () => {};
    recordToolCallStart.mockReturnValueOnce(new Promise((resolve) => (recorded = resolve)));
    const question = {
      question: "Which?",
      header: "Pick",
      options: [
        { label: "a", description: "" },
        { label: "b", description: "" },
      ],
      multiSelect: false,
    };
    const asked = { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_use_id: "q1", tool_input: { questions: [question] } };
    const heard = post(asked);
    await vi.waitFor(() => expect(recordToolCallStart).toHaveBeenCalled());
    lifecycle.reap(ID);
    recorded();
    await heard;
    expect(publishQuestion).not.toHaveBeenCalled();
    open(true);
    await post(asked);
    expect(publishQuestion).toHaveBeenCalledTimes(1);
  });

  it("still closes the tool call, and tells of the file it wrote", async () => {
    lifecycle.reap(ID);
    await post(EDITED);
    expect(recordToolCallEnd).toHaveBeenCalledTimes(1);
    expect(publishFileWrite).toHaveBeenCalledWith(path.resolve("/w/a.ts"));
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
      killTmux: endOrphan,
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

describe("what waits for a hook that comes after the close", () => {
  it("ends what a restored record presumed or had running, on the idle nudge too", async () => {
    ptys.delete(ID);
    endOrphan(ID);
    forgetCalls();
    activity.set(ID, { working: false, waiting: false, event: "Stop", background: 2, presumedIdle: true });
    await post(IDLE);
    expect(activity.get(ID)).toMatchObject({ waiting: false, background: 0, event: "Stop" });
    expect(activity.get(ID)?.presumedIdle).toBeUndefined();
    expect([publish, publishToPhone, notifyTaskFinished].flatMap((spy) => spy.mock.calls)).toEqual([]);
  });

  it("does not take a running turn for over on the idle nudge", async () => {
    await post({ hook_event_name: "UserPromptSubmit", prompt: "go" });
    lifecycle.reap(ID);
    await post(IDLE);
    expect(activity.get(ID)?.working).toBe(true);
  });

  it("no longer holds a turn that the restart restored for an old one", () => {
    noteRestoredWorking([{ id: ID, working: true, at: 5 }]);
    ptys.delete(ID);
    endOrphan(ID);
    expect(restoredWorkingAt(ID)).toBeNull();
  });

  // A terminal lost while its session went on: closing it later runs no teardown here.
  it("hears once that the turn is done", async () => {
    const done = vi.fn(async () => {});
    registerClaudeCompletionHook(ID, done);
    ptys.delete(ID);
    endOrphan(ID);
    await post(STOP);
    await post(STOP);
    expect(done.mock.calls).toEqual([[{ didError: false }]]);
  });

  it("hears that a translation will not come", async () => {
    lifecycle.reap(ID);
    failPendingTranslation.mockClear();
    await post(STOP);
    expect(failPendingTranslation).toHaveBeenCalledWith(ID, expect.any(String));
  });

  it("reads nothing of the conversation that was left", async () => {
    ptys.delete(ID);
    expect(lastPrompts.get(ID)).toBe("go");
    claudeSessionIds.set(ID, ID);
    endOrphan(ID);
    forgetTitle.mockClear();
    await post({ hook_event_name: "SessionStart", source: "clear", session_id: NEXT });
    expect([lastPrompts.has(ID), claudeSessionIds.has(ID)]).toEqual([false, false]);
    expect(forgetTitle).toHaveBeenCalledWith(ID);
  });
});

describe("a session with no terminal here that is ended", () => {
  const ASKED = { hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_use_id: "q1", tool_input: {} };
  beforeEach(() => ptys.delete(ID));

  it("takes its open dialog with it", async () => {
    await post(ASKED);
    expect(openDialogsOf(ID)).toHaveLength(1);
    expect(endOrphan(ID)).toBe(true);
    expect(openDialogsOf(ID)).toEqual([]);
  });

  it("is ended too when it went just before the kill", async () => {
    vi.mocked(tmuxKill).mockReturnValueOnce("absent");
    await post(ASKED);
    expect(endOrphan(ID)).toBe(false);
    expect(openDialogsOf(ID)).toEqual([]);
    activity.delete(ID);
    lastPrompts.delete(ID);
    forgetCalls();
    await post(IDLE);
    expectNothing();
  });

  // Prompts are looked up by the id Claude gave itself before the conversation the mark names.
  it("is not read by the id of the claude that ran, once a fork moved it", async () => {
    claudeSessionIds.set(ID, ID);
    endOrphan(ID);
    await post({ hook_event_name: "SessionStart", source: "fork", session_id: NEXT });
    expect([clearedClaudeIdOf(ID), claudeSessionIds.has(ID)]).toEqual([NEXT, false]);
  });

  it("keeps it, and its hooks count, when tmux did not end it", async () => {
    vi.mocked(tmuxKill).mockReturnValueOnce("unknown");
    await post(ASKED);
    expect(endOrphan(ID)).toBe(false);
    expect(openDialogsOf(ID)).toHaveLength(1);
    await post(IDLE);
    expect(activity.get(ID)?.waiting).toBe(true);
    expect(notifyTaskFinished).toHaveBeenCalledTimes(1);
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
