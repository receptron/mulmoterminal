// @vitest-environment node
// Answering a live AskUserQuestion dialog on the host (#1685). The property worth pinning above
// all others: the bytes that reach the PTY are built from the HOST's record of the dialog and the
// caller's option indexes — never from anything the caller sent as text. A client that could put a
// control byte on the wire could type anything into somebody's terminal.
import type { WriteOutcome } from "../../../server/infra/process/write-outcome";
import { describe, it, expect, vi } from "vitest";
import { answerPermission, answerQuestion, forgetAnsweredQuestion, type AnswerQuestionDeps } from "../../../server/session/answerQuestion";
import type { RecordedCall } from "../../../common/askQuestion";

const DOWN = "\x1b[B";
const ENTER = "\r";

const CALL = (toolUseId: string, status: string, multiSelect = false): RecordedCall => ({
  toolUseId,
  toolName: "AskUserQuestion",
  status,
  toolInput: {
    questions: [
      {
        question: "Red or blue?",
        header: "Color",
        options: [{ label: "Red" }, { label: "Blue" }],
        multiSelect,
      },
    ],
  },
});

const deps = (calls: RecordedCall[], write = vi.fn((): WriteOutcome => "written")): AnswerQuestionDeps & { write: ReturnType<typeof vi.fn> } => ({
  callsOf: async () => calls,
  write,
  otherWriteCount: () => 0,
  dialogGeneration: () => 0,
  // The watch is the last question's, as the PreToolUse hook that opened it leaves it.
  watchedDialog: () => calls.at(-1)?.toolUseId,
  pause: async () => {},
  gapMs: 0,
});

describe("answerQuestion", () => {
  // A permission dialog opening resets the shared count. A question answer started after that must
  // not read the fresh zero as "nothing typed into this question": the watch is no longer its own.
  // A host restart forgets the watch while the question stays open in tmux: still answerable.
  it("answers a question whose watch was lost to a host restart", async () => {
    const d = { ...deps([CALL("t1", "running")]), watchedDialog: () => undefined };
    expect(await answerQuestion(d, { sessionId: "w2", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: true });
    expect(d.write).toHaveBeenCalled();
    forgetAnsweredQuestion("w2");
  });

  it("types nothing into a dialog that has closed, though its call is still recorded as running", async () => {
    const d = { ...deps([CALL("t1", "running")]), stillOpen: () => false };
    expect(await answerQuestion(d, { sessionId: "w3", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).not.toHaveBeenCalled();
  });

  it("stops where it is when the dialog closes between two keys", async () => {
    const open = deps([CALL("t1", "running")]);
    const d = { ...open, stillOpen: () => open.write.mock.calls.length === 0 };
    expect(await answerQuestion(d, { sessionId: "w4", toolUseId: "t1", picks: [[1]] })).toEqual({ ok: false, reason: "partial" });
    expect(open.write).toHaveBeenCalledTimes(1);
    forgetAnsweredQuestion("w4");
  });

  it("refuses when the typing watch belongs to another dialog", async () => {
    const d = { ...deps([CALL("t1", "running")]), watchedDialog: () => "permission-dialog" };
    expect(await answerQuestion(d, { sessionId: "w1", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).not.toHaveBeenCalled();
  });

  it("types the keystrokes for the chosen option", async () => {
    const d = deps([CALL("t1", "running")]);

    expect(await answerQuestion(d, { sessionId: "sess1a", toolUseId: "t1", picks: [[1]] })).toEqual({ ok: true });
    expect(d.write.mock.calls.map((call) => call[1])).toEqual([DOWN, ENTER]);
  });

  // The race this function exists to close: answered in the terminal a moment ago, and the keys
  // would land in the prompt underneath.
  it("refuses when that dialog has already closed", async () => {
    const d = deps([CALL("t1", "completed")]);

    expect(await answerQuestion(d, { sessionId: "sess2a", toolUseId: "t1", picks: [[1]] })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).not.toHaveBeenCalled();
  });

  it("refuses a toolUseId that is not the dialog on screen", async () => {
    const d = deps([CALL("t2", "running")]);

    expect(await answerQuestion(d, { sessionId: "sess3a", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).not.toHaveBeenCalled();
  });

  it("refuses picks that do not fit the questions", async () => {
    const d = deps([CALL("t1", "running")]);

    expect(await answerQuestion(d, { sessionId: "sess4a", toolUseId: "t1", picks: [[5]] })).toEqual({ ok: false, reason: "bad-picks" });
    expect(await answerQuestion(d, { sessionId: "sess4a", toolUseId: "t1", picks: [] })).toEqual({ ok: false, reason: "bad-picks" });
    expect(await answerQuestion(d, { sessionId: "sess4a", toolUseId: "t1", picks: [[0, 1]] })).toEqual({ ok: false, reason: "bad-picks" });
    expect(d.write).not.toHaveBeenCalled();
  });

  // A session that outlived a server restart is viewable but not writable — say so rather than
  // reporting a success nothing acted on.
  it("reports a session it cannot type into", async () => {
    const d = deps(
      [CALL("t1", "running")],
      vi.fn((): WriteOutcome => "refused"),
    );

    expect(await answerQuestion(d, { sessionId: "sess5a", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "unwritable" });
  });

  // A sequence that stopped part way has already moved the dialog; "unwritable" would invite a
  // retry, and a retry computes its keys from a state the dialog is no longer in.
  it("reports a part-answered dialog as partial, not as a plain failure", async () => {
    const write = vi.fn().mockReturnValueOnce("written").mockReturnValue("refused");
    const d = deps([CALL("t1", "running", true)], write);

    expect(await answerQuestion(d, { sessionId: "sess6a", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "partial" });
    expect(write.mock.calls).toHaveLength(2); // the refused one, and nothing after it
  });

  it("reports a dialog it could not type into at all as unwritable", async () => {
    const d = deps(
      [CALL("t1", "running")],
      vi.fn((): WriteOutcome => "refused"),
    );

    expect(await answerQuestion(d, { sessionId: "sess6c", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "unwritable" });
  });

  // And it is CLAIMED, so no client can replay a fresh sequence over the state it left behind.
  it("claims a dialog it left part-answered", async () => {
    const write = vi.fn().mockReturnValueOnce("written").mockReturnValue("refused");
    const partial = deps([CALL("t1", "running", true)], write);
    await answerQuestion(partial, { sessionId: "sess6b", toolUseId: "t1", picks: [[0]] });

    const retry = deps([CALL("t1", "running", true)]);
    expect(await answerQuestion(retry, { sessionId: "sess6b", toolUseId: "t1", picks: [[1]] })).toEqual({ ok: false, reason: "closed" });
    expect(retry.write).not.toHaveBeenCalled();
  });

  // Typed again, its Down would go one option further and choose what nobody chose.
  it("claims a dialog whose first key may have arrived, and types nothing after it", async () => {
    const d = deps(
      [CALL("t1", "running")],
      vi.fn((): WriteOutcome => "unsure"),
    );
    const request = { sessionId: "sess6d", toolUseId: "t1", picks: [[1]] };
    expect(await answerQuestion(d, request)).toEqual({ ok: false, reason: "partial" });
    expect(await answerQuestion(d, request)).toEqual({ ok: false, reason: "closed" });
    expect(d.write).toHaveBeenCalledTimes(1);
  });

  // THE INVARIANT. Everything written is a key this module built; nothing the caller sent appears.
  it("writes only control keys, never anything the caller supplied", async () => {
    const d = deps([CALL("t1", "running", true)]);

    await answerQuestion(d, { sessionId: "sess7a", toolUseId: "t1", picks: [[0, 1]] });

    const written = d.write.mock.calls.map((call) => call[1]);
    expect(written.every((chunk) => chunk === DOWN || chunk === ENTER)).toBe(true);
  });

  // Two clients answering at once is not hypothetical here: the pane and the phone are exactly the
  // pair this module was written to serve. Both can read the dialog as still open, and their paced
  // keystrokes would then interleave — the first commits the dialog and the second's leftovers land
  // at the prompt underneath, where an arrow reaches the input history and Enter runs it.
  it("lets one answer through at a time, per session", async () => {
    const d = deps([CALL("t1", "running", true)]);
    const first = answerQuestion(d, { sessionId: "sess8a", toolUseId: "t1", picks: [[0, 1]] });
    const second = answerQuestion(d, { sessionId: "sess8a", toolUseId: "t1", picks: [[0]] });

    expect(await second).toEqual({ ok: false, reason: "closed" });
    expect(await first).toEqual({ ok: true });
    // Exactly one stream's worth: toggle, down, toggle, down x2 to Submit, enter, review enter.
    expect(d.write.mock.calls).toHaveLength(7);
  });

  it("holds the lock per session, not across them", async () => {
    const d = deps([CALL("t1", "running")]);
    const [a, b] = await Promise.all([
      answerQuestion(d, { sessionId: "sess9a", toolUseId: "t1", picks: [[0]] }),
      answerQuestion(d, { sessionId: "sess9b", toolUseId: "t1", picks: [[0]] }),
    ]);

    expect([a, b]).toEqual([{ ok: true }, { ok: true }]);
  });

  // A failed answer must not leave the session unanswerable for the rest of the process's life.
  it("releases the lock when an answer fails", async () => {
    const d = deps(
      [CALL("t1", "running")],
      vi.fn((): WriteOutcome => "refused"),
    );
    expect(await answerQuestion(d, { sessionId: "sess10a", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "unwritable" });

    const after = deps([CALL("t1", "running")]);
    expect(await answerQuestion(after, { sessionId: "sess10a", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: true });
  });

  // The lock keeps two ANSWERS apart. This is the other half: the person at the keyboard answers the
  // dialog inside one of the pauses, and the rest of the sequence would land on the prompt beneath.
  it("stops as soon as anything else types into the session", async () => {
    let others = 0;
    const write = vi.fn((): WriteOutcome => "written");
    const d: AnswerQuestionDeps & { write: ReturnType<typeof vi.fn> } = {
      callsOf: async () => [CALL("t1", "running", true)],
      write,
      otherWriteCount: () => others,
      dialogGeneration: () => 0,
      watchedDialog: () => "t1",
      // The user's keystroke lands in the gap after the first key goes out.
      pause: async () => {
        if (write.mock.calls.length === 1) others = 1;
      },
      gapMs: 0,
    };

    // `partial`, not `closed`: one key already went in, so the dialog is not where a retry would
    // assume it is.
    expect(await answerQuestion(d, { sessionId: "s9", toolUseId: "t1", picks: [[0, 1]] })).toEqual({ ok: false, reason: "partial" });
    expect(write.mock.calls).toHaveLength(1); // nothing after the interruption
  });

  // Interrupted before anything went out, the dialog is untouched — an ordinary `closed`, which the
  // pane passes over in silence.
  it("reports an interruption that beat the first key as closed", async () => {
    const write = vi.fn((): WriteOutcome => "written");
    const d: AnswerQuestionDeps & { write: ReturnType<typeof vi.fn> } = {
      callsOf: async () => [CALL("t1", "running", true)],
      write,
      otherWriteCount: () => 1,
      dialogGeneration: () => 0,
      watchedDialog: () => "t1",
      pause: async () => {},
      gapMs: 0,
    };

    expect(await answerQuestion(d, { sessionId: "s9b", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(write).not.toHaveBeenCalled();
  });

  // The dialog is read asynchronously, and a keystroke can land during that read. Counting starts
  // when the answer is claimed — BEFORE the read — so this one is seen; taking a baseline after the
  // read would fold it in and let the sequence carry on into a dialog the user had already closed.
  it("yields to a keystroke that lands while the dialog is being read", async () => {
    let others = 0;
    const write = vi.fn((): WriteOutcome => "written");
    const d: AnswerQuestionDeps & { write: ReturnType<typeof vi.fn> } = {
      callsOf: async () => {
        others = 1; // the user answers in the terminal while we are reading the history
        return [CALL("t1", "running")];
      },
      write,
      otherWriteCount: () => others,
      dialogGeneration: () => 0,
      watchedDialog: () => "t1",
      pause: async () => {},
      gapMs: 0,
    };

    expect(await answerQuestion(d, { sessionId: "s10", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(write).not.toHaveBeenCalled();
  });

  // The record does not close the moment the keys go out: the terminal has to process that final
  // Enter and Claude has to report it. A second request in that window would otherwise pass the
  // "still running" check and type its sequence into whatever the screen became.
  it("refuses a second answer to a dialog it already submitted", async () => {
    const calls = [CALL("t1", "running")];
    const d = deps(calls);

    expect(await answerQuestion(d, { sessionId: "s11", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: true });
    // callsOf still reports it running — the close has not arrived yet.
    expect(await answerQuestion(d, { sessionId: "s11", toolUseId: "t1", picks: [[1]] })).toEqual({ ok: false, reason: "closed" });
    expect(d.write.mock.calls).toHaveLength(1); // only the first answer's Enter
  });

  it("answers the NEXT dialog of a session it has already answered one for", async () => {
    const first = deps([CALL("t1", "running")]);
    expect(await answerQuestion(first, { sessionId: "s12", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: true });

    const second = deps([CALL("t2", "running")]);
    expect(await answerQuestion(second, { sessionId: "s12", toolUseId: "t2", picks: [[0]] })).toEqual({ ok: true });
  });

  // A claim must not be released while the host still reports that dialog open — a clock would do
  // exactly that. What ends it is the session going away.
  it("forgets the claim with the session", async () => {
    const d = deps([CALL("t1", "running")]);
    expect(await answerQuestion(d, { sessionId: "gone", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: true });
    expect(await answerQuestion(d, { sessionId: "gone", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });

    forgetAnsweredQuestion("gone");
    expect(await answerQuestion(d, { sessionId: "gone", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: true });
  });

  // The count runs from when the DIALOG appeared, so a keystroke that landed BEFORE this request
  // reached the host is seen too — the case a watcher installed per request could never observe.
  it("refuses when the terminal was typed into before the request arrived", async () => {
    const write = vi.fn((): WriteOutcome => "written");
    const d: AnswerQuestionDeps & { write: ReturnType<typeof vi.fn> } = {
      callsOf: async () => [CALL("t1", "running")],
      write,
      otherWriteCount: () => 1, // the user answered in the terminal a moment ago
      dialogGeneration: () => 0,
      watchedDialog: () => "t1",
      pause: async () => {},
      gapMs: 0,
    };

    expect(await answerQuestion(d, { sessionId: "before", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(write).not.toHaveBeenCalled();
  });
});

describe("answerQuestion across dialogs", () => {
  // A keystroke lands in a pause, then the next dialog opens and resets the count to zero. Read alone,
  // the count would say nothing happened and the rest of the keys would go into the new dialog.
  it("stops when another dialog opens mid-sequence, even though that resets the count", async () => {
    const state = { others: 0, generation: 0 };
    const write = vi.fn((): WriteOutcome => "written");
    const d: AnswerQuestionDeps & { write: ReturnType<typeof vi.fn> } = {
      callsOf: async () => [CALL("t1", "running", true)],
      write,
      otherWriteCount: () => state.others,
      dialogGeneration: () => state.generation,
      watchedDialog: () => "t1",
      pause: async () => {
        if (write.mock.calls.length === 1) state.generation += 1; // a PermissionRequest: count back to 0
      },
      gapMs: 0,
    };

    expect(await answerQuestion(d, { sessionId: "g1", toolUseId: "t1", picks: [[0, 1]] })).toEqual({ ok: false, reason: "partial" });
    expect(write.mock.calls).toHaveLength(1);
  });

  // The claim is shared with permission answers: a permission answer refused because no permission is
  // open must not clear it, or this dialog could be answered twice.
  it("keeps its claim through a refused permission answer", async () => {
    const d = deps([CALL("t1", "running")]);
    const permission = {
      callsOf: d.callsOf,
      askOf: () => undefined,
      screenOf: async () => "",
      write: d.write,
      otherWriteCount: () => 0,
      dialogGeneration: () => 0,
      watchedDialog: () => "t1",
      takesKeys: () => true,
    };
    expect(await answerQuestion(d, { sessionId: "g2", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: true });
    expect(await answerPermission(permission, { sessionId: "g2", toolUseId: "t1", allow: true })).toEqual({ ok: false, reason: "closed" });
    expect(await answerQuestion(d, { sessionId: "g2", toolUseId: "t1", picks: [[0]] })).toEqual({ ok: false, reason: "closed" });
    expect(d.write.mock.calls).toHaveLength(1);
    forgetAnsweredQuestion("g2");
  });
});

// Answering in the user's own words (#1693): the same guarded path, with the keys aimed at the
// dialog's `Type something` row — which is a text FIELD, not a decline.
describe("answering in words", () => {
  it("walks to the text row, types, and commits", async () => {
    const d = deps([CALL("t1", "running")]);

    expect(await answerQuestion(d, { sessionId: "w1", toolUseId: "t1", text: "green please" })).toEqual({ ok: true });
    expect(d.write.mock.calls.map((call) => call[1])).toEqual([DOWN, DOWN, "green please", ENTER]);
  });

  it("refuses a dialog that is not the one on screen", async () => {
    const d = deps([CALL("t2", "running")]);

    expect(await answerQuestion(d, { sessionId: "w2", toolUseId: "t1", text: "green" })).toEqual({ ok: false, reason: "closed" });
    expect(d.write).not.toHaveBeenCalled();
  });

  it("claims the dialog it answered, like any other answer", async () => {
    const d = deps([CALL("t1", "running")]);
    await answerQuestion(d, { sessionId: "w3", toolUseId: "t1", text: "green" });

    expect(await answerQuestion(d, { sessionId: "w3", toolUseId: "t1", text: "again" })).toEqual({ ok: false, reason: "closed" });
  });

  // Empty text would land on the row and press Enter, which DECLINES the question outright.
  it("refuses empty words rather than declining by accident", async () => {
    const d = deps([CALL("t1", "running")]);

    expect(await answerQuestion(d, { sessionId: "w4", toolUseId: "t1", text: "" })).toEqual({ ok: false, reason: "bad-picks" });
    expect(d.write).not.toHaveBeenCalled();
  });
});
