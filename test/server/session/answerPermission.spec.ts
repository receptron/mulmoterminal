// @vitest-environment node
// Answering a permission dialog on the host (#4027). One digit, chosen by the host from its own record
// of the dialog and the screen — and nothing at all when either says the dialog is no longer there,
// since a denial or an Esc sends no hook and the record alone would still call it open.
import { describe, it, expect, vi } from "vitest";
import { answerPermission, answerQuestion, forgetAnsweredQuestion, type AnswerPermissionDeps } from "../../../server/session/answerQuestion";
import type { RecordedCall } from "../../../common/askQuestion";
import type { PermissionAsk } from "../../../server/session/permissionPrompt";

const INPUT = { command: "touch x" };
const ASK: PermissionAsk = { toolName: "Bash", toolInput: INPUT };
const RUNNING: RecordedCall = { toolUseId: "toolu_1", toolName: "Bash", toolInput: INPUT, status: "running" };
const DIALOG = [" Do you want to proceed?", " ❯ 1. Yes", "   2. Yes, and always allow", "   3. No", "", " esc to cancel"].join("\n");

const deps = (overrides: Partial<AnswerPermissionDeps> = {}): AnswerPermissionDeps & { write: ReturnType<typeof vi.fn> } => ({
  callsOf: async () => [RUNNING],
  askOf: () => ASK,
  screenOf: async () => DIALOG,
  otherWriteCount: () => 0,
  dialogGeneration: () => 0,
  ...overrides,
  write: vi.fn(() => true),
});

describe("answerPermission", () => {
  it("presses 1 for Yes and the No row's digit for No", async () => {
    const yes = deps();
    expect(await answerPermission(yes, { sessionId: "p1", toolUseId: "toolu_1", allow: true })).toEqual({ ok: true });
    expect(yes.write.mock.calls).toEqual([["p1", "1"]]);
    const no = deps();
    expect(await answerPermission(no, { sessionId: "p2", toolUseId: "toolu_1", allow: false })).toEqual({ ok: true });
    expect(no.write.mock.calls).toEqual([["p2", "3"]]);
  });

  it("refuses when the screen no longer shows the dialog (denied or Esc'd at the keyboard)", async () => {
    const d = deps({ screenOf: async () => "❯ " });
    expect(await answerPermission(d, { sessionId: "p3", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).not.toHaveBeenCalled();
  });

  it("refuses a dialog the record does not hold open", async () => {
    const cases: Partial<AnswerPermissionDeps>[] = [
      { askOf: () => undefined },
      { callsOf: async () => [{ ...RUNNING, status: "completed" }] },
      { callsOf: async () => [{ ...RUNNING, toolUseId: "toolu_2" }] },
      { askOf: () => ({ toolName: "Bash", toolInput: { command: "rm x" } }) },
    ];
    await Promise.all(
      cases.map(async (override, i) => {
        const d = deps(override);
        expect(await answerPermission(d, { sessionId: `p4-${i}`, toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
        expect(d.write).not.toHaveBeenCalled();
      }),
    );
  });

  it("yields to anything typed since the dialog opened, before and while the screen is read", async () => {
    const before = deps({ otherWriteCount: () => 1 });
    expect(await answerPermission(before, { sessionId: "p5", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
    const counts = [0, 1];
    const during = deps({ otherWriteCount: () => counts.shift() ?? 1 });
    expect(await answerPermission(during, { sessionId: "p6", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
    expect(before.write).not.toHaveBeenCalled();
    expect(during.write).not.toHaveBeenCalled();
  });

  it("answers once: a second request for the same dialog is refused until the record moves on", async () => {
    const d = deps();
    expect(await answerPermission(d, { sessionId: "p7", toolUseId: "toolu_1", allow: true })).toEqual({ ok: true });
    expect(await answerPermission(d, { sessionId: "p7", toolUseId: "toolu_1", allow: false })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).toHaveBeenCalledTimes(1);
    forgetAnsweredQuestion("p7");
  });

  it("refuses two answers racing for one session", async () => {
    const d = deps();
    const [first, second] = await Promise.all([
      answerPermission(d, { sessionId: "p8", toolUseId: "toolu_1", allow: true }),
      answerPermission(d, { sessionId: "p8", toolUseId: "toolu_1", allow: false }),
    ]);
    expect([first, second]).toEqual([{ ok: true }, { ok: false, reason: "closed" }]);
    expect(d.write).toHaveBeenCalledTimes(1);
  });

  // Reading the screen waits (the host gathers the screen's metadata too). A hook, an answer or a
  // new dialog landing in that wait makes the screen in hand somebody else's.
  it("refuses when the dialog moves on while the screen is being read", async () => {
    const cases: ((state: { ask: PermissionAsk | undefined; calls: RecordedCall[]; generation: number }) => void)[] = [
      (state) => (state.ask = undefined), // PostToolUse: approved at the keyboard
      (state) => (state.ask = { ...ASK }), // the next call's PermissionRequest, same tool and input
      (state) => (state.calls = [{ ...RUNNING, status: "completed" }]),
      (state) => (state.generation += 1), // another dialog opened
    ];
    await Promise.all(
      cases.map(async (move, i) => {
        const state = { ask: ASK as PermissionAsk | undefined, calls: [RUNNING], generation: 0 };
        const d = deps({
          askOf: () => state.ask,
          callsOf: async () => state.calls,
          dialogGeneration: () => state.generation,
          screenOf: async () => {
            move(state);
            return DIALOG;
          },
        });
        expect(await answerPermission(d, { sessionId: `p10-${i}`, toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
        expect(d.write).not.toHaveBeenCalled();
      }),
    );
  });

  // The two commands share one claim. A question answer refused because no QUESTION is open must not
  // clear the permission's claim, or the same permission could be answered twice.
  it("keeps its claim through a refused question answer", async () => {
    const d = deps();
    const question = { callsOf: d.callsOf, write: d.write, otherWriteCount: () => 0, dialogGeneration: () => 0, pause: async () => {}, gapMs: 0 };
    expect(await answerPermission(d, { sessionId: "p11", toolUseId: "toolu_1", allow: true })).toEqual({ ok: true });
    expect(await answerQuestion(question, { sessionId: "p11", toolUseId: "toolu_1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(await answerPermission(d, { sessionId: "p11", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).toHaveBeenCalledTimes(1);
    forgetAnsweredQuestion("p11");
  });

  it("reports a session it cannot type into", async () => {
    const d = { ...deps(), write: vi.fn(() => false) };
    expect(await answerPermission(d, { sessionId: "p9", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "unwritable" });
  });
});
