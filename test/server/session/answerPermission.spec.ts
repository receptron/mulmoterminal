// @vitest-environment node
// Answering a permission dialog on the host (#4027). One digit, chosen by the host from its own record
// of the dialog and the screen — and nothing at all when either says the dialog is no longer there,
// since a denial or an Esc sends no hook and the record alone would still call it open.
import type { WriteOutcome } from "../../../server/infra/process/write-outcome";
import { describe, it, expect, vi } from "vitest";
import { answerPermission, answerQuestion, forgetAnsweredQuestion, type AnswerPermissionDeps } from "../../../server/session/answerQuestion";
import type { RecordedCall } from "../../../common/askQuestion";
import { PERMISSION_DIALOG, type PermissionAsk } from "../../../server/session/permissionPrompt";

const INPUT = { command: "touch x", description: "Run it" };
const ASK: PermissionAsk = { toolName: "Bash", toolInput: INPUT };
const RUNNING: RecordedCall = { toolUseId: "toolu_1", toolName: "Bash", toolInput: INPUT, status: "running" };
const DIALOG = [
  " Bash command\n Run it\n╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌\n touch x\n╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌\n Do you want to proceed?",
  " ❯ 1. Yes",
  "   2. Yes, and switch to auto mode · auto mode handles these prompts for you",
  "   3. No",
  "",
  " esc to cancel",
].join("\n");

const deps = (overrides: Partial<AnswerPermissionDeps> = {}): AnswerPermissionDeps & { write: ReturnType<typeof vi.fn> } => ({
  callsOf: async () => [RUNNING],
  askOf: () => ASK,
  screenOf: async () => DIALOG,
  otherWriteCount: () => 0,
  dialogGeneration: () => 0,
  watchedDialog: () => PERMISSION_DIALOG,
  takesKeys: () => true,
  ...overrides,
  write: vi.fn((): WriteOutcome => "written"),
});

describe("answerPermission", () => {
  // Judged beside the write: a pane gone, or in tmux copy-mode, would take the digit itself and the
  // claim would then hide a dialog that is still open.
  it("refuses, writes nothing and claims nothing when the pane cannot take a key", async () => {
    const d = deps({ takesKeys: () => false });
    expect(await answerPermission(d, { sessionId: "pk1", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).not.toHaveBeenCalled();
    expect(await answerPermission(deps(), { sessionId: "pk1", toolUseId: "toolu_1", allow: true })).toEqual({ ok: true });
  });

  it("refuses when the screen cannot be read", async () => {
    const d = deps({ screenOf: async () => Promise.reject(new Error("the pane could not be read")) });
    expect(await answerPermission(d, { sessionId: "pk2", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).not.toHaveBeenCalled();
  });

  it("presses 1 for Yes and the No row's digit for No", async () => {
    const yes = deps();
    expect(await answerPermission(yes, { sessionId: "p1", toolUseId: "toolu_1", allow: true })).toEqual({ ok: true });
    expect(yes.write.mock.calls).toEqual([["p1", "1"]]);
    const no = deps();
    expect(await answerPermission(no, { sessionId: "p2", toolUseId: "toolu_1", allow: false })).toEqual({ ok: true });
    expect(no.write.mock.calls).toEqual([["p2", "3"]]);
  });

  // The edit dialog names its file: a screen about another file is another call's dialog.
  it("answers an edit dialog only when it names the recorded call's file", async () => {
    const input = { file_path: "/repo/app.ts", old_string: "a", new_string: "b" };
    const editDialog = (name: string) => [` Do you want to make this edit to ${name}?`, " ❯ 1. Yes", "   2. No", ""].join("\n");
    // One ask object: the witness compares the recorded ask by identity.
    const editAsk: PermissionAsk = { toolName: "Edit", toolInput: input };
    const editDeps = (name: string) =>
      deps({
        askOf: () => editAsk,
        callsOf: async () => [{ ...RUNNING, toolName: "Edit", toolInput: input }],
        screenOf: async () => editDialog(name),
      });
    const other = editDeps("other.ts");
    expect(await answerPermission(other, { sessionId: "pe1", toolUseId: "toolu_1", allow: false })).toEqual({ ok: false, reason: "closed" });
    expect(other.write).not.toHaveBeenCalled();
    const same = editDeps("app.ts");
    expect(await answerPermission(same, { sessionId: "pe2", toolUseId: "toolu_1", allow: false })).toEqual({ ok: true });
    expect(same.write.mock.calls).toEqual([["pe2", "2"]]);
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

  // Reading the screen is awaited. A hook, an answer or a new dialog landing in that wait makes the
  // screen in hand somebody else's.
  it("refuses when the dialog moves on while the screen is being read", async () => {
    const cases: ((state: { ask: PermissionAsk | undefined; calls: RecordedCall[]; generation: number }) => void)[] = [
      (state) => (state.ask = undefined), // PostToolUse: approved at the keyboard
      (state) => (state.ask = { ...ASK }), // the next call's PermissionRequest, same tool and input
      (state) => (state.calls = [{ ...RUNNING, status: "completed" }]),
      (state) => (state.calls = [{ ...RUNNING, toolUseId: "toolu_2" }]), // another running call, same tool and input
      (state) => (state.generation += 1), // another dialog opened
    ];
    await Promise.all(
      cases.map(async (move, i) => {
        const state = { ask: ASK as PermissionAsk | undefined, calls: [RUNNING], generation: 0 };
        const d = deps({
          askOf: () => state.ask,
          callsOf: async () => state.calls,
          dialogGeneration: () => state.generation,
          watchedDialog: () => PERMISSION_DIALOG,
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

  // The LAST read of the record is awaited too, so the decision is made after it, beside the write:
  // anything that changes while it is read refuses the key.
  it("refuses when the dialog moves on during the last read of the record", async () => {
    const cases: ((state: { ask: PermissionAsk | undefined; others: number; generation: number }) => void)[] = [
      (state) => (state.others = 1),
      (state) => (state.ask = { ...ASK }),
      (state) => (state.generation += 1),
    ];
    await Promise.all(
      cases.map(async (move, i) => {
        const state = { ask: ASK as PermissionAsk | undefined, others: 0, generation: 0 };
        let reads = 0;
        const d = deps({
          askOf: () => state.ask,
          otherWriteCount: () => state.others,
          dialogGeneration: () => state.generation,
          watchedDialog: () => PERMISSION_DIALOG,
          callsOf: async () => {
            reads += 1;
            if (reads === 2) move(state);
            return [RUNNING];
          },
        });
        expect(await answerPermission(d, { sessionId: `p12-${i}`, toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
        expect(d.write).not.toHaveBeenCalled();
      }),
    );
  });

  // One lock for both kinds: while either is reading, the other refuses without reading anything.
  it("shares one lock with question answers, in both directions", async () => {
    const held = { release: () => {} };
    const gate = new Promise<void>((resolve) => (held.release = resolve));
    const slowScreen = deps({
      screenOf: async () => {
        await gate;
        return DIALOG;
      },
    });
    const questionReads = vi.fn(async () => [RUNNING]);
    const question = {
      callsOf: questionReads,
      write: vi.fn((): WriteOutcome => "written"),
      otherWriteCount: () => 0,
      dialogGeneration: () => 0,
      watchedDialog: () => "toolu_1",
      pause: async () => {},
      gapMs: 0,
    };
    const permission = answerPermission(slowScreen, { sessionId: "p13", toolUseId: "toolu_1", allow: true });
    await Promise.resolve();
    expect(await answerQuestion(question, { sessionId: "p13", toolUseId: "toolu_1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(questionReads).not.toHaveBeenCalled();
    held.release();
    expect(await permission).toEqual({ ok: true });
    forgetAnsweredQuestion("p13");

    const slowRecord = { release: () => {} };
    const recordGate = new Promise<void>((resolve) => (slowRecord.release = resolve));
    const slowQuestion = {
      ...question,
      callsOf: async () => {
        await recordGate;
        return [];
      },
    };
    const permissionReads = vi.fn(async () => [RUNNING]);
    const pending = answerQuestion(slowQuestion, { sessionId: "p14", toolUseId: "toolu_1", picks: [[0]] });
    await Promise.resolve();
    expect(await answerPermission(deps({ callsOf: permissionReads }), { sessionId: "p14", toolUseId: "toolu_1", allow: true })).toEqual({
      ok: false,
      reason: "closed",
    });
    expect(permissionReads).not.toHaveBeenCalled();
    slowRecord.release();
    await pending;
  });

  // The two commands share one claim. A question answer refused because no QUESTION is open must not
  // clear the permission's claim, or the same permission could be answered twice.
  it("keeps its claim through a refused question answer", async () => {
    const d = deps();
    const question = {
      callsOf: d.callsOf,
      write: d.write,
      otherWriteCount: () => 0,
      dialogGeneration: () => 0,
      watchedDialog: () => "toolu_1",
      pause: async () => {},
      gapMs: 0,
    };
    expect(await answerPermission(d, { sessionId: "p11", toolUseId: "toolu_1", allow: true })).toEqual({ ok: true });
    expect(await answerQuestion(question, { sessionId: "p11", toolUseId: "toolu_1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(await answerPermission(d, { sessionId: "p11", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).toHaveBeenCalledTimes(1);
    forgetAnsweredQuestion("p11");
  });

  // A failed write claims nothing, so the same dialog can still be answered once the PTY takes it.
  it("reports a session it cannot type into, and answers it on the next try", async () => {
    const d = { ...deps(), write: vi.fn((): WriteOutcome => "refused") };
    expect(await answerPermission(d, { sessionId: "p9", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "unwritable" });
    const retry = deps();
    expect(await answerPermission(retry, { sessionId: "p9", toolUseId: "toolu_1", allow: true })).toEqual({ ok: true });
    expect(retry.write.mock.calls).toEqual([["p9", "1"]]);
    forgetAnsweredQuestion("p9");
  });

  it("claims a dialog whose digit may have arrived", async () => {
    const d = { ...deps(), write: vi.fn((): WriteOutcome => "unsure") };
    const request = { sessionId: "p9u", toolUseId: "toolu_1", allow: true };
    expect(await answerPermission(d, request)).toEqual({ ok: false, reason: "partial" });
    expect(await answerPermission(d, request)).toEqual({ ok: false, reason: "closed" });
    expect(d.write).toHaveBeenCalledTimes(1);
    forgetAnsweredQuestion("p9u");
  });

  it("refuses a bash dialog showing another command than the recorded one", async () => {
    const d = deps({ screenOf: async () => DIALOG.replace(" touch x\n", " rm -rf x\n") });
    expect(await answerPermission(d, { sessionId: "pb1", toolUseId: "toolu_1", allow: true })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).not.toHaveBeenCalled();
  });
});
