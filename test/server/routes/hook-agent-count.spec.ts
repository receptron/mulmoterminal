// @vitest-environment node
// The hook route says which agent of a live session each hook came from (#4387).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import express from "express";
import { routeCall, jsonPost } from "../../helpers/routeCall";
import { mountHookRoute } from "../../../server/routes/hook-routes";
import { ptys } from "../../../server/session/registry";
import { fakePtyEntry } from "../../helpers/fakePtyEntry";

const ID = "33333333-4444-4555-8666-777777777788";
const countAgentHook = vi.fn();
const app = express();
app.use(express.json());
mountHookRoute(app, {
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
  countAgentHook,
});
const call = routeCall(app);
const postHook = (body: Record<string, unknown>) => call("/api/hook", jsonPost({ session_id: ID, ...body }, { "x-mt-session": ID }));

beforeEach(() => countAgentHook.mockClear());
afterEach(() => ptys.delete(ID));

describe("counting agents (#4387)", () => {
  it.each([
    ["a subagent", "agent-7", "agent-7"],
    ["the main agent", undefined, undefined],
    ["a malformed id", 7, undefined],
  ])("names %s", async (_name, agent_id, agentId) => {
    ptys.set(ID, fakePtyEntry());
    await postHook({ hook_event_name: "PreToolUse", tool_name: "Read", agent_id });
    expect(countAgentHook).toHaveBeenCalledWith(ID, expect.objectContaining({ event: "PreToolUse", agentId }));
  });

  it("ignores a session with no pty here", async () => {
    await postHook({ hook_event_name: "PreToolUse", agent_id: "agent-7" });
    expect(countAgentHook).not.toHaveBeenCalled();
  });
});
