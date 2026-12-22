// @vitest-environment node
// PermissionRequest (#4027): the hook that says WHICH call a permission dialog is about. It must
// record that and nothing else — the dialog is already known to every flag through PreToolUse and
// the Notification after it, so this event moving one of them would change behaviour for every
// session that never touches a phone.
import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { fakePtyEntry } from "../../helpers/fakePtyEntry.js";
import { mountHookRoute } from "../../../server/routes/hook-routes";
import { lastHookEvent, permissionAsks, ptys } from "../../../server/session/registry";
import { dialogGeneration, noteOtherWrite, otherWriteCount, stopWatchingOtherWrites, watchedDialog } from "../../../server/session/write-to-session";
import { PERMISSION_DIALOG } from "../../../server/session/permissionPrompt";

// The real one writes the user's own activity file.
vi.mock("../../../server/session/registry.js", async (original) => ({
  ...(await original<typeof import("../../../server/session/registry.js")>()),
  persistActivityState: () => undefined,
}));
vi.mock("../../../server/session/session-reads.js", () => ({ latestUserPrompt: vi.fn(async () => null) }));
// Stop and Notification start a finished-task push in the background; isolate it from local push settings.
vi.mock("../../../server/session/activity/task-push.js", () => ({ notifyTaskFinished: vi.fn(async () => {}) }));

const ID = "11111111-2222-4333-8444-555555555557";
const NO_PTY = "11111111-2222-4333-8444-555555555558";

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
  uiPort: "34567",
};

const app = express();
app.use(express.json());
mountHookRoute(app, deps);
const call = routeCall(app);

const postHook = async (body: Record<string, unknown>, session = ID) => {
  const res = await call("/api/hook", jsonPost(body, { "x-mt-session": session }));
  expect(res.status).toBe(200);
};

const INPUT = { command: "touch x", description: "make x" };
const PERMISSION = { hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: INPUT, permission_suggestions: [] };

beforeEach(() => {
  vi.clearAllMocks();
  permissionAsks.clear();
  lastHookEvent.delete(ID);
  ptys.set(ID, fakePtyEntry({ cwd: "/w/x" }));
});

describe("PermissionRequest hook", () => {
  it("records which call the dialog is about, and starts counting other typing", async () => {
    noteOtherWrite(ID);
    await postHook(PERMISSION);

    expect(permissionAsks.get(ID)).toEqual({ toolName: "Bash", toolInput: INPUT });
    expect(otherWriteCount(ID)).toBe(0);
    const generation = dialogGeneration(ID);
    noteOtherWrite(ID); // counted only because the hook started watching
    expect(otherWriteCount(ID)).toBe(1);

    await postHook(PERMISSION); // the next dialog starts clean, and is a different dialog
    expect(otherWriteCount(ID)).toBe(0);
    expect(dialogGeneration(ID)).toBe(generation + 1);
    // The count is now the permission dialog's: a question answer must not take it for its own.
    expect(watchedDialog(ID)).toBe(PERMISSION_DIALOG);
    stopWatchingOtherWrites(ID);
  });

  // The question dialog fires PermissionRequest too. It is already watched under the question's own
  // id; taking the watch over would refuse every answer to the question.
  it("leaves a question's dialog alone when its PermissionRequest arrives", async () => {
    const QUESTION_INPUT = { questions: [{ question: "Red or blue?", header: "Color", options: [{ label: "Red" }, { label: "Blue" }], multiSelect: false }] };
    await postHook({ hook_event_name: "PreToolUse", tool_name: "AskUserQuestion", tool_use_id: "toolu_q", tool_input: QUESTION_INPUT });
    const generation = dialogGeneration(ID);
    noteOtherWrite(ID);
    await postHook({ hook_event_name: "PermissionRequest", tool_name: "AskUserQuestion", tool_input: QUESTION_INPUT, permission_suggestions: [] });

    expect(watchedDialog(ID)).toBe("toolu_q");
    expect(dialogGeneration(ID)).toBe(generation);
    expect(otherWriteCount(ID)).toBe(1);
    expect(permissionAsks.has(ID)).toBe(false);
    stopWatchingOtherWrites(ID);
  });

  it("moves no flag, no newest-event record and no tool history", async () => {
    await postHook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "toolu_1", tool_input: INPUT });
    vi.clearAllMocks();
    await postHook(PERMISSION);

    expect(lastHookEvent.get(ID)).toBe("PreToolUse");
    [deps.setWorking, deps.setWaiting, deps.raiseDialog, deps.publishActivity, deps.noteWorkPhase, deps.recordToolCallStart, deps.recordToolCallEnd].forEach(
      (fn) => expect(fn).not.toHaveBeenCalled(),
    );
  });

  it("keeps the ask through the dialog's own Notification, and drops it on any other hook", async () => {
    await postHook(PERMISSION);
    await postHook({ hook_event_name: "Notification", notification_type: "permission_prompt", message: "Claude needs your permission" });
    expect(permissionAsks.has(ID)).toBe(true);

    await postHook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "toolu_1", tool_input: INPUT });
    expect(permissionAsks.has(ID)).toBe(false);
  });

  // A background subagent keeps firing hooks while the main agent's dialog waits (#4031).
  it("keeps the main agent's ask through a subagent's hooks, and drops it on the main agent's", async () => {
    await postHook(PERMISSION);
    await postHook({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_use_id: "toolu_s", tool_input: { command: "sleep 4" }, agent_id: "a1" });
    await postHook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "toolu_s", tool_input: { command: "sleep 4" }, agent_id: "a1" });
    expect(permissionAsks.get(ID)).toEqual({ toolName: "Bash", toolInput: INPUT });
    expect(deps.recordToolCallStart).toHaveBeenCalledWith(ID, expect.objectContaining({ toolUseId: "toolu_s", agentId: "a1" }));

    await postHook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "toolu_1", tool_input: INPUT });
    expect(permissionAsks.has(ID)).toBe(false);
  });

  it("records a subagent's ask as its own, and drops it only on that subagent's hooks", async () => {
    await postHook({ ...PERMISSION, agent_id: "a1" });
    expect(permissionAsks.get(ID)).toEqual({ toolName: "Bash", toolInput: INPUT, agentId: "a1" });
    await postHook({ hook_event_name: "PreToolUse", tool_name: "Read", tool_use_id: "toolu_m", tool_input: {} });
    await postHook({ hook_event_name: "PreToolUse", tool_name: "Read", tool_use_id: "toolu_o", tool_input: {}, agent_id: "a2" });
    expect(permissionAsks.has(ID)).toBe(true);

    await postHook({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "toolu_1", tool_input: INPUT, agent_id: "a1" });
    expect(permissionAsks.has(ID)).toBe(false);
  });

  // Deny and Esc send no PostToolUse: the asking agent's next hook of any kind says the dialog is gone.
  it.each(["Stop", "UserPromptSubmit"])("drops the ask on %s, with no approval hook before it", async (event) => {
    await postHook(PERMISSION);
    await postHook({ hook_event_name: event, prompt: "next" });
    expect(permissionAsks.has(ID)).toBe(false);
  });

  it("is ignored for a session with no pty here, and without a tool name", async () => {
    await postHook(PERMISSION, NO_PTY);
    await postHook({ ...PERMISSION, tool_name: undefined });

    expect(permissionAsks.size).toBe(0);
  });
});
