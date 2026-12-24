// @vitest-environment node
// The newest hook event (#3413) is recorded as a hook ARRIVES, before any of the route's awaited work.
// Recorded after it, a slow hook finishing second would overwrite the one that came after it — a
// prompt read from disk landing on top of the permission prompt that followed — and a hook still in
// that work when its session is reaped would write the record back for an id nothing reaps again.
import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { mountHookRoute } from "../../../server/routes/hook-routes";
import { waitingOnPermission } from "../../../server/routes/issueSessionWatch";
import { dialogMark } from "../../../server/session/activity/dialog-record";
import { noteRestoredWorking, restoredWorkingAt } from "../../../server/session/activity/restored-working";
import { activity, lastHookEvent, lastPrompts, openQuestions, ptys } from "../../../server/session/registry";

const promptRead = vi.hoisted(() => ({ release: (): void => undefined }));
// The real one writes the user's own activity file.
vi.mock("../../../server/session/registry.js", async (original) => ({
  ...(await original<typeof import("../../../server/session/registry.js")>()),
  persistActivityState: () => undefined,
}));
vi.mock("../../../server/infra/process/tmux.js", async (original) => ({ ...(await original<object>()), tmuxClearStartupMark: async () => undefined }));
vi.mock("../../../server/session/session-reads.js", () => ({
  // The UserPromptSubmit header hook awaits this read; the spec decides when it returns.
  latestUserPrompt: vi.fn(
    () =>
      new Promise<null>((resolve) => {
        promptRead.release = () => resolve(null);
      }),
  ),
  sessionLastTurn: vi.fn(async () => ({ prompt: null, reply: null })),
}));

const ID = "4078f9a6-4ce0-4906-a544-ca0cf917eb97";

const deps = {
  setWorking: vi.fn(),
  setWaiting: vi.fn(),
  raiseDialog: vi.fn(),
  setBackground: vi.fn(),
  publishActivity: vi.fn(),
  forgetTitle: vi.fn(),
  noteTitleTurn: vi.fn(),
  noteWorkPhase: vi.fn(),
  maybeGenerateTitle: vi.fn(async () => {}),
  recordToolCallStart: vi.fn(async () => {}),
  recordToolCallEnd: vi.fn(async () => {}),
  publishDirConfig: vi.fn(),
  publishFileWrite: vi.fn(),
  publishPromptSubmitted: vi.fn(),
  publishQuestion: vi.fn(),
  noteHookEventMoved: vi.fn(),
  uiPort: "34567",
};

const app = express();
app.use(express.json());
mountHookRoute(app, deps);
const call = routeCall(app);

const post = (body: Record<string, unknown>) => call("/api/hook", jsonPost({ session_id: ID, cwd: "/tmp/probe", ...body }));

beforeEach(() => {
  const entry = { term: { pid: 1 }, ws: null, buffer: "", cwd: "/tmp/probe", tmux: true, active: false, agent: "claude" };
  ptys.set(ID, entry as unknown as NonNullable<ReturnType<typeof ptys.get>>);
  lastHookEvent.delete(ID);
  openQuestions.delete(ID);
  activity.delete(ID);
  lastPrompts.delete(ID);
  deps.noteHookEventMoved.mockClear();
  deps.raiseDialog.mockClear();
});

describe("the newest hook event", () => {
  it("follows the order hooks arrive in, not the order their awaited work finishes", async () => {
    const slowPrompt = post({ hook_event_name: "UserPromptSubmit", prompt: "go" });
    await vi.waitFor(() => expect(lastHookEvent.get(ID)).toBe("UserPromptSubmit"));
    const block = await post({ hook_event_name: "Notification", notification_type: "permission_prompt" });
    expect(block.status).toBe(200);
    promptRead.release();
    expect((await slowPrompt).status).toBe(200);
    expect(lastHookEvent.get(ID)).toBe("Notification");
  });

  it("is not written back for a session reaped while its hook was still in awaited work", async () => {
    const slowPrompt = post({ hook_event_name: "UserPromptSubmit", prompt: "go" });
    await vi.waitFor(() => expect(lastHookEvent.get(ID)).toBe("UserPromptSubmit"));
    ptys.delete(ID);
    lastHookEvent.delete(ID);
    promptRead.release();
    await slowPrompt;
    expect(lastHookEvent.has(ID)).toBe(false);
  });

  // #3895: a dialog in the cell the user is VIEWING moves no flag, so this is the only report of it.
  it("reports each move with the event it moved from, viewed or not", async () => {
    const viewed = ptys.get(ID);
    if (viewed) viewed.active = true;
    await post({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion" });
    await post({ hook_event_name: "Notification", notification_type: "permission_prompt" });
    expect(deps.noteHookEventMoved.mock.calls).toEqual([
      [ID, undefined, false],
      [ID, "PreToolUse", false],
    ]);
    expect(deps.raiseDialog).not.toHaveBeenCalled();
  });

  // #3848: a background agent's hooks arrive while the question waits; none of them closes it.
  it("keeps a question open until its own PostToolUse, reporting each move", async () => {
    await post({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_use_id: "q1" });
    await post({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "b1" });
    expect(openQuestions.get(ID)?.has("q1")).toBe(true);
    await post({ hook_event_name: "PostToolUse", tool_name: "AskUserQuestion", tool_use_id: "q1" });
    expect(openQuestions.get(ID)?.size).toBe(0);
    expect(deps.noteHookEventMoved.mock.calls).toEqual([
      [ID, undefined, false],
      [ID, "PreToolUse", true],
    ]);
  });

  // Nothing but this says that a form was answered, and whoever was to be told of it must not be.
  it.each(["elicitation_response", "elicitation_complete"])("no longer waits on a form once %s says that it is over", async (over) => {
    await post({ hook_event_name: "Notification", notification_type: "elicitation_dialog" });
    const open = dialogMark(ID);
    expect(waitingOnPermission(lastHookEvent.get(ID))).toBe(true);
    await post({ hook_event_name: "Notification", notification_type: over });
    expect(waitingOnPermission(lastHookEvent.get(ID))).toBe(false);
    expect(dialogMark(ID)).not.toBe(open);
  });

  // The chat, a covered cell and the terminal's width go by the newest hook alone.
  it("still waits on the one form that is left of two", async () => {
    const form = (notification_type: string, agent_id?: string) => post({ hook_event_name: "Notification", notification_type, agent_id });
    await form("elicitation_dialog");
    await form("elicitation_dialog", "background");
    await form("elicitation_response", "background");
    expect(waitingOnPermission(lastHookEvent.get(ID))).toBe(true);
    await form("elicitation_response");
    expect(waitingOnPermission(lastHookEvent.get(ID))).toBe(false);
  });

  it("still waits on the permission prompt a form opened over, and marks each of the two", async () => {
    const marks = [dialogMark(ID)];
    const notify = async (notification_type: string): Promise<void> => {
      await post({ hook_event_name: "Notification", notification_type });
      marks.push(dialogMark(ID));
      expect(waitingOnPermission(lastHookEvent.get(ID)), notification_type).toBe(true);
    };
    await notify("permission_prompt");
    await notify("elicitation_dialog");
    await notify("elicitation_response");
    expect(new Set(marks).size).toBeGreaterThanOrEqual(3);
  });

  it("marks a call that went on, which is all that says a prompt no record holds was answered", async () => {
    await post({ hook_event_name: "Notification", notification_type: "permission_prompt" });
    activity.delete(ID);
    const waiting = dialogMark(ID);
    await post({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "b1" });
    expect(dialogMark(ID)).not.toBe(waiting);
  });

  it("marks a question that opened", async () => {
    await post({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "b1" });
    const before = dialogMark(ID);
    await post({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_use_id: "q1" });
    expect(dialogMark(ID)).not.toBe(before);
  });

  it("reports nothing for a notification that does not move the newest event", async () => {
    await post({ hook_event_name: "PreToolUse", tool_name: "Bash" });
    deps.noteHookEventMoved.mockClear();
    await post({ hook_event_name: "Notification", notification_type: "auth_success" });
    expect(deps.noteHookEventMoved).not.toHaveBeenCalled();
    expect(lastHookEvent.get(ID)).toBe("PreToolUse");
  });
});

// A server that restarted hears a session before anything is attached to it (#4230).
it.each([
  ["a turn that is on now", { hook_event_name: "UserPromptSubmit" }, {}, null],
  ["a turn that asks now", { hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: {} }, {}, null],
  [
    "nothing about codex's turns, which its rollout tells",
    { hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: {} },
    { "x-mt-agent": "codex", "x-mt-hook": "PermissionRequest", "x-mt-session": ID },
    5,
  ],
])("says of a session with no pty yet, as the hook arrives, %s", async (_what, body, headers, restoredAt) => {
  ptys.delete(ID);
  noteRestoredWorking([{ id: ID, working: true, at: 5 }]);
  const posted = call("/api/hook", jsonPost({ session_id: ID, cwd: "/tmp/probe", ...body }, headers));
  await vi.waitFor(() => expect(restoredWorkingAt(ID)).toBe(restoredAt));
  promptRead.release();
  await posted;
  expect(restoredWorkingAt(ID)).toBe(restoredAt);
});
