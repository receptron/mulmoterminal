// @vitest-environment node
// The phone's two permission commands (#4027). `getOpenQuestion` carries the dialog BESIDE `question`,
// so a phone that predates it is unaffected; `answerPermission` takes a boolean and nothing it could
// mistake for one.
import { describe, it, expect, vi } from "vitest";
import { createTerminalSessionHandlers } from "../../../../../server/backends/remoteHost/handlers/terminalSession";
import type { AnswerResult } from "../../../../../common/askQuestion";

const SESSION = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const PROMPT = { sessionId: SESSION, toolUseId: "toolu_1", toolName: "Bash", summary: "touch x" };

const handlersWith = (answerPermission = vi.fn(async (): Promise<AnswerResult> => ({ ok: true }))) => ({
  answerPermission,
  handlers: createTerminalSessionHandlers({
    listTerminalSessions: vi.fn(),
    captureTerminalScreen: vi.fn(),
    captureTerminalTranscript: vi.fn(),
    writeToSession: vi.fn(() => "written" as const),
    writeToPaneInFront: vi.fn(() => "written" as const),
    canClearBox: () => false,
    submitSequence: () => "\r",
    sessionAgent: () => "claude",
    launchTerminal: vi.fn(),
    openQuestion: async () => null,
    answerQuestion: vi.fn(),
    openPermission: async () => PROMPT,
    answerPermission,
  }),
});

describe("permission commands", () => {
  it("returns the permission dialog beside the question", async () => {
    const { handlers } = handlersWith();
    expect(await handlers.getOpenQuestion?.({ sessionId: SESSION })).toEqual({ question: null, permission: PROMPT });
  });

  it.each([true, false])("answers with the boolean the phone sent (%s)", async (allow) => {
    const { handlers, answerPermission } = handlersWith();
    expect(await handlers.answerPermission?.({ sessionId: SESSION, toolUseId: "toolu_1", allow })).toEqual({ ok: true });
    expect(answerPermission).toHaveBeenCalledWith(SESSION, "toolu_1", allow);
  });

  it("refuses anything that is not a boolean, a missing toolUseId, or a malformed session", async () => {
    const { handlers, answerPermission } = handlersWith();
    await expect(handlers.answerPermission?.({ sessionId: SESSION, toolUseId: "toolu_1", allow: "true" })).rejects.toThrow(/allow/);
    await expect(handlers.answerPermission?.({ sessionId: SESSION, toolUseId: "toolu_1" })).rejects.toThrow(/allow/);
    await expect(handlers.answerPermission?.({ sessionId: SESSION, allow: true })).rejects.toThrow(/toolUseId/);
    await expect(handlers.answerPermission?.({ sessionId: "abc", toolUseId: "toolu_1", allow: true })).rejects.toThrow(/session/);
    expect(answerPermission).not.toHaveBeenCalled();
  });

  it("shows the phone why a refused answer did not land", async () => {
    const { handlers } = handlersWith(vi.fn(async (): Promise<AnswerResult> => ({ ok: false, reason: "closed" })));
    await expect(handlers.answerPermission?.({ sessionId: SESSION, toolUseId: "toolu_1", allow: true })).rejects.toThrow(
      "That permission prompt is no longer open.",
    );
  });
});
