// @vitest-environment node
// The antigravity branch of /api/hook, pinned at the ROUTE: antigravity-hook.spec.ts proves the
// translation, this proves it is wired — a turn's first model call lights 'working', its Stop flags
// the cell and sends the finished push, and the session comes from the header alone.
import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { mountHookRoute } from "../../../server/routes/hook-routes";
import { heldSessions } from "../../../server/session/agents-at-work";
import { forgetTerminalLost, noteTerminalLost } from "../../../server/session/pty/lost-terminals";
import { antigravityConfirmedConversations, ptys } from "../../../server/session/registry";
import { registerCompletionHook, unregisterCompletionHook } from "../../../server/session/activity/completion-hooks";
import { forgetJustEnded, noteJustEnded } from "../../../server/session/just-ended";
import { antigravityRunOwnsTurn } from "../../../server/session/scheduled/scheduled-antigravity";

// A hook naming its conversation maps the session to it, and the mapping is appended to the real
// ~/.mulmoterminal log. Stubbed so a test never records a session that never existed there.
const remembered = vi.hoisted(() => [] as { sessionId: string; conversationId: string; cwd: string }[]);
// Whether the session is a scheduled run; the real mark is a write to the log on disk.
const scheduledRun = vi.hoisted(() => ({ is: false }));
vi.mock("../../../server/session/registry.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../server/session/registry.js")>()),
  isUserScheduledSession: () => scheduledRun.is,
  rememberAntigravityConversation: vi.fn((sessionId: string, conversationId: string, cwd: string) => {
    remembered.push({ sessionId, conversationId, cwd });
  }),
}));

vi.mock("../../../server/session/session-reads.js", () => ({
  latestUserPrompt: vi.fn(async () => null),
  sessionLastTurn: vi.fn(async () => ({ prompt: null, reply: null })),
  antigravityCurrentTurnReply: vi.fn(async () => null),
}));

const ID = "4078f9a6-4ce0-4906-a544-ca0cf917eb96";
const AGY_OWN_ID = "11723809-6245-4649-a089-d243228ab19b";
const BASE = { conversationId: AGY_OWN_ID, workspacePaths: ["/tmp/probe"], modelName: "gemini-3.8-flash-high" };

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

const postAgy = async (hook: string, payload: Record<string, unknown>, headers: Record<string, string> = { "x-mt-session": ID }) => {
  const res = await call("/api/hook", jsonPost(payload, { "x-mt-agent": "antigravity", "x-mt-hook": hook, ...headers }));
  expect(res.status).toBe(200);
};

const liveCell = (active: boolean) => {
  const entry = { term: { pid: 1 }, ws: null, buffer: "", cwd: "/tmp/probe", tmux: true, active, agent: "antigravity" };
  ptys.set(ID, entry as unknown as NonNullable<ReturnType<typeof ptys.get>>);
};

beforeEach(() => {
  ptys.delete(ID);
  forgetJustEnded(ID);
  forgetTerminalLost(ID);
  antigravityConfirmedConversations.clear();
  remembered.length = 0;
  scheduledRun.is = false;
  unregisterCompletionHook(ID);
  vi.clearAllMocks();
});

describe("/api/hook with x-mt-agent: antigravity", () => {
  it("lights 'working' on the turn's first model call", async () => {
    liveCell(false);
    await postAgy("PreInvocation", { ...BASE, invocationNum: 0 });
    expect(deps.setWorking).toHaveBeenCalledWith(ID, true, "UserPromptSubmit");
  });

  it("does not re-announce a later model call in the same turn", async () => {
    liveCell(false);
    await postAgy("PreInvocation", { ...BASE, invocationNum: 2 });
    expect(deps.setWorking).not.toHaveBeenCalled();
  });

  it("flags an unwatched cell when the turn stops", async () => {
    liveCell(false);
    await postAgy("Stop", { ...BASE, terminationReason: "NO_TOOL_CALL", fullyIdle: true });
    expect(deps.setWaiting).toHaveBeenCalledWith(ID, true, "Stop");
    expect(deps.setWorking).toHaveBeenCalledWith(ID, false, "Stop");
  });

  it("only clears 'working' on the cell the user is looking at", async () => {
    liveCell(true);
    await postAgy("Stop", BASE);
    expect(deps.setWaiting).not.toHaveBeenCalled();
    expect(deps.setWorking).toHaveBeenCalledWith(ID, false, "Stop");
  });

  it("still maps a session that lost its terminal and was then ended, for its next start, and shows nothing of it", async () => {
    vi.spyOn(heldSessions, "has").mockReturnValue(true);
    noteTerminalLost(ID, { agent: "antigravity", cwd: "/tmp/probe" } as unknown as Parameters<typeof noteTerminalLost>[1]);
    noteJustEnded(ID);
    await postAgy("Stop", BASE);
    expect(remembered).toEqual([{ sessionId: ID, conversationId: AGY_OWN_ID, cwd: "/tmp/probe" }]);
    expect(deps.publishActivity).not.toHaveBeenCalled();
    expect(deps.setWaiting).not.toHaveBeenCalled();
  });

  it("does nothing without x-mt-session, though agy's own id is a well-formed uuid", async () => {
    await postAgy("Stop", BASE, {});
    expect(deps.setWaiting).not.toHaveBeenCalled();
    expect(deps.setWorking).not.toHaveBeenCalled();
  });

  // A scheduled antigravity run's recorder: another agent posting a Stop under the id it inherited
  // must not end it, and agy's own Stop does.
  it("ends a recorder bound to antigravity on agy's Stop, and not on another agent's", async () => {
    const recorder = vi.fn();
    registerCompletionHook(ID, recorder, "antigravity-hook");
    await call("/api/hook", jsonPost({ hook_event_name: "Stop", session_id: ID }, { "x-mt-session": ID }));
    await call("/api/hook", jsonPost({ conversation_id: "c", status: "completed" }, { "x-mt-agent": "cursor", "x-mt-hook": "stop", "x-mt-session": ID }));
    await vi.waitFor(() => expect(deps.setWorking).toHaveBeenCalled());
    expect(recorder).not.toHaveBeenCalled();
    await postAgy("Stop", BASE);
    await vi.waitFor(() => expect(recorder).toHaveBeenCalledWith({ didError: false }));
  });

  it("does not end a claude recorder on agy's Stop", async () => {
    const recorder = vi.fn();
    registerCompletionHook(ID, recorder, "stop-hook");
    await postAgy("Stop", BASE);
    await call("/api/hook", jsonPost({ hook_event_name: "Notification", session_id: ID }, { "x-mt-session": ID }));
    expect(recorder).not.toHaveBeenCalled();
  });

  // An agy the run starts inherits its session id and posts its own Stop under it, and a turn typed
  // later into the run's own conversation posts one too: only the Stop of the turn that answered the
  // seed, as agy reports it in lastUserInput, ends the run.
  it("ends a scheduled run's recorder only on the Stop of the turn that answered its seed", async () => {
    const recorder = vi.fn();
    const NESTED = "22222222-3333-4444-8555-666666666666";
    const SEED = "the prompt (scheduled run 4078f9a6-4ce0-4906-a544-ca0cf917eb96)";
    registerCompletionHook(ID, recorder, "antigravity-hook", antigravityRunOwnsTurn(SEED));
    await postAgy("Stop", { ...BASE, conversationId: NESTED, lastUserInput: "a child's own prompt" });
    await postAgy("PreInvocation", { ...BASE, conversationId: NESTED, invocationNum: 0, lastUserInput: "a child's own prompt" });
    await postAgy("Stop", { ...BASE, conversationId: NESTED, lastUserInput: "a child's own prompt" });
    await postAgy("Stop", { ...BASE, lastUserInput: "a later turn someone typed" });
    await postAgy("Stop", BASE);
    await vi.waitFor(() => expect(deps.setWorking).toHaveBeenCalledTimes(5));
    expect(recorder).not.toHaveBeenCalled();
    await postAgy("Stop", { ...BASE, lastUserInput: SEED });
    await vi.waitFor(() => expect(recorder).toHaveBeenCalledWith({ didError: false }));
  });

  // In this sequence the seed's Stop is the run's first eligible hook and also consumes its
  // registration, so the binding has to be decided before that.
  it("maps a scheduled run only from the Stop of the turn that answered its seed", async () => {
    const recorder = vi.fn();
    const NESTED = "22222222-3333-4444-8555-666666666666";
    const SEED = "the prompt (scheduled run 4078f9a6-4ce0-4906-a544-ca0cf917eb96)";
    liveCell(false);
    scheduledRun.is = true;
    registerCompletionHook(ID, recorder, "antigravity-hook", antigravityRunOwnsTurn(SEED));
    await postAgy("PreInvocation", { ...BASE, conversationId: NESTED, invocationNum: 0, lastUserInput: "a child's own prompt" });
    await postAgy("Stop", { ...BASE, conversationId: NESTED, lastUserInput: "a child's own prompt" });
    expect(remembered).toEqual([]);
    await postAgy("Stop", { ...BASE, lastUserInput: SEED });
    expect(remembered).toEqual([{ sessionId: ID, conversationId: AGY_OWN_ID, cwd: "/tmp/probe" }]);
    await vi.waitFor(() => expect(recorder).toHaveBeenCalledWith({ didError: false }));
  });

  // The session's conversation comes from its own hook, not from timing: agy creates the directory at
  // the first prompt, so the cell whose prompt came first would otherwise be taken by another (#4049).
  it("maps the session to the conversation its hook names", async () => {
    liveCell(false);
    await postAgy("PreInvocation", { ...BASE, invocationNum: 0 });
    expect(remembered).toEqual([{ sessionId: ID, conversationId: AGY_OWN_ID, cwd: "/tmp/probe" }]);
    expect(antigravityConfirmedConversations.get(ID)).toBe(AGY_OWN_ID);
  });

  // A second agy in another window of the session posts under the session's id.
  it("does not map the session to the conversation of an agy started beside its own, whose turns still show", async () => {
    liveCell(false);
    const beside = { ...BASE, conversationId: "9adf6586-78a8-43e8-819e-96d1393a371f" };
    const besideHeaders = { "x-mt-session": ID, "x-mt-process": "other" };
    await postAgy("PreInvocation", { ...beside, invocationNum: 0 }, besideHeaders);
    expect(deps.setWorking).toHaveBeenLastCalledWith(ID, true, "UserPromptSubmit");
    await postAgy("Stop", beside, besideHeaders);
    expect(deps.setWorking).toHaveBeenLastCalledWith(ID, false, "Stop");
    expect(remembered).toEqual([]);
    await postAgy("PreInvocation", { ...BASE, invocationNum: 0 }, { "x-mt-session": ID, "x-mt-process": "agent" });
    expect(remembered).toEqual([{ sessionId: ID, conversationId: AGY_OWN_ID, cwd: "/tmp/probe" }]);
  });

  // A Stop on a cell already idle moves no flag, so the binding itself has to publish.
  it("maps the session from a Stop alone and tells the cell", async () => {
    liveCell(false);
    await postAgy("Stop", { ...BASE, terminationReason: "NO_TOOL_CALL", fullyIdle: true });
    expect(remembered).toEqual([{ sessionId: ID, conversationId: AGY_OWN_ID, cwd: "/tmp/probe" }]);
    expect(deps.publishActivity).toHaveBeenCalledWith(ID);
  });

  // An agy the session starts inherits its id: its hooks arrive after the session's own first one.
  it("keeps a live session's conversation when a child agy's hooks name another", async () => {
    const NESTED = "22222222-3333-4444-8555-666666666666";
    liveCell(false);
    await postAgy("PreInvocation", { ...BASE, invocationNum: 0 });
    await postAgy("PreInvocation", { ...BASE, conversationId: NESTED, invocationNum: 0, lastUserInput: "a child's own prompt" });
    await postAgy("Stop", { ...BASE, conversationId: NESTED, lastUserInput: "a child's own prompt" });
    expect(remembered).toEqual([{ sessionId: ID, conversationId: AGY_OWN_ID, cwd: "/tmp/probe" }]);
    expect(antigravityConfirmedConversations.get(ID)).toBe(AGY_OWN_ID);
  });

  it("maps nothing for a hook from a session with no live agy cell", async () => {
    await postAgy("PreInvocation", { ...BASE, invocationNum: 0 });
    expect(remembered).toEqual([]);
  });
});
