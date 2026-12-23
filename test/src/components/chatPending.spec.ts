import { describe, it, expect } from "vitest";
import { rowIdsByText, rowIdsSaying, stillPending, turnEnded, withSent, withShown, type PendingEcho } from "../../../src/components/chatPending";
import type { AttentionStatus } from "../../../src/components/attentionStatus";
import type { TranscriptRowKind, TranscriptTurn } from "../../../common/transcriptView";

const turn = (...rows: [TranscriptRowKind, string][]): TranscriptTurn => ({ at: null, rows: rows.map(([kind, text]) => ({ kind, text })) });
/** A turn with its own start time, so two of them with the same prompt are different turns. */
const turnAt = (at: string, ...rows: [TranscriptRowKind, string][]): TranscriptTurn => ({ ...turn(...rows), at });
const STATUSES: AttentionStatus[] = ["working", "blocked", "done", "idle"];
/** Sends are made after read 3 had started; read 4 is the first one asked for after them. */
const READ_BEFORE_SEND = 3;
const READ_AFTER_SEND = 4;
const send = (echoes: PendingEcho[], text: string, turns: TranscriptTurn[] = []): PendingEcho[] => withSent(echoes, text, turns, READ_BEFORE_SEND);
const after = (echoes: PendingEcho[], turns: TranscriptTurn[]): PendingEcho[] => stillPending(echoes, turns, READ_AFTER_SEND);
const texts = (echoes: PendingEcho[]): string[] => echoes.map((echo) => echo.text);

describe("rowIdsSaying", () => {
  it("names the user rows with the text across turns, ignoring surrounding whitespace", () => {
    const turns = [turn(["user", "go"], ["assistant", "go"]), turn(["user", " go\n"]), turn(["unknown", "go"], ["tool", "go"])];
    expect(rowIdsSaying(turns, "go")).toHaveLength(2);
  });

  it("is empty for no turns, a turn with no rows, or text nobody said", () => {
    expect(rowIdsSaying([], "go")).toEqual([]);
    expect(rowIdsSaying([turn()], "go")).toEqual([]);
    expect(rowIdsSaying([turn(["user", "gone"])], "go")).toEqual([]);
  });

  it("names a row the same on every page that holds it, whatever left the front", () => {
    const first = turnAt("t1", ["user", "go"]);
    const second = turnAt("t2", ["user", "x"], ["assistant", "y"], ["user", "go"]);
    const [, kept] = rowIdsSaying([first, second], "go");
    expect(rowIdsSaying([second], "go")).toEqual([kept]);
    expect(rowIdsSaying([turnAt("t2", ["user", "x"], ["assistant", "y"], ["user", "go"], ["user", "go"])], "go")[0]).toBe(kept);
  });
});

describe("a clipped user row (#4249)", () => {
  it("never retires a message that says the same as what is left of it", () => {
    const page = (row: TranscriptTurn["rows"][number]) => [{ at: "t1", rows: [{ kind: "user" as const, text: "go" }, row] }];
    const sent = send([], "ok", page({ kind: "user", text: "ok next task" }));
    expect(after(sent, page({ kind: "user", text: "ok", clipped: true }))).toHaveLength(1);
    expect(after(sent, page({ kind: "user", text: "ok" }))).toEqual([]);
  });

  it("does not move the names of the rows after it", () => {
    const rows = (clipped: boolean) => [
      { kind: "user" as const, text: "a", clipped },
      { kind: "user" as const, text: "ok" },
    ];
    expect(rowIdsByText([{ at: "t1", rows: rows(true) }]).get("ok")).toEqual(rowIdsByText([{ at: "t1", rows: rows(false) }]).get("ok"));
  });
});

describe("an interruption row (#4195)", () => {
  const marker = "[Request interrupted by user]";
  it("never retires a message typed in the same words, which an unmarked row would", () => {
    const sent = withSent([], marker, [], READ_BEFORE_SEND);
    expect(
      stillPending(sent, [turnAt("t1", ["user", "go"]), { at: "t2", rows: [{ kind: "user", text: marker, interruption: true }] }], READ_AFTER_SEND),
    ).toHaveLength(1);
    expect(stillPending(sent, [turnAt("t1", ["user", "go"], ["user", marker])], READ_AFTER_SEND)).toEqual([]);
  });

  it("is not named, and does not move the names of the rows after it", () => {
    const rows = (interruption: boolean) => [
      { kind: "user" as const, text: "go" },
      { kind: "user" as const, text: marker, interruption },
      { kind: "user" as const, text: "ok" },
    ];
    const marked = rowIdsByText([{ at: "t1", rows: rows(true) }]);
    const plain = rowIdsByText([{ at: "t1", rows: rows(false) }]);
    expect(marked.has(marker)).toBe(false);
    expect(plain.has(marker)).toBe(true);
    expect(marked.get("ok")).toEqual(plain.get("ok"));
  });
});

describe("withShown", () => {
  it("keeps every user row any page showed, by its text, after the page that showed it is gone", () => {
    const first = [turnAt("t1", ["user", "ok"], ["assistant", "ok"])];
    const shown = withShown(withShown(new Map(), first), [turnAt("t2", ["user", " go "])]);
    expect(shown.get("ok")).toEqual(rowIdsSaying(first, "ok"));
    expect(shown.get("go")).toHaveLength(1);
    expect([...shown.keys()].sort()).toEqual(["go", "ok"]);
  });

  it("adds nothing for no turns and leaves the map it was given alone", () => {
    const shown = withShown(new Map(), [turnAt("t1", ["user", "ok"])]);
    expect(withShown(shown, [])).toEqual(shown);
    withShown(shown, [turnAt("t2", ["user", "ok"])]);
    expect(shown.get("ok")).toHaveLength(1);
  });
});

describe("withSent / stillPending", () => {
  it("keeps an echo while the transcript changes without its row — the mid-turn send (#3626)", () => {
    const sent = send([], "also do this", [turn(["user", "start"])]);
    const moved = [turn(["user", "start"], ["assistant", "working on it"], ["tool", "Bash"])];
    expect(after(sent, moved)).toEqual(sent);
  });

  it("retires the echo once its user row appears", () => {
    expect(after(send([], "go"), [turn(["user", "go"])])).toEqual([]);
  });

  it("is not retired by the same words said before it was sent", () => {
    const before = [turn(["user", "ok"], ["assistant", "done"])];
    const sent = send([], "ok", before);
    expect(after(sent, before)).toEqual(sent);
    expect(after(sent, [...before, turn(["user", "ok"])])).toEqual([]);
  });

  it("retires two identical messages one row at a time", () => {
    const twice = send(send([], "ok"), "ok");
    const one = after(twice, [turn(["user", "ok"])]);
    expect(texts(one)).toEqual(["ok"]);
    expect(after(one, [turn(["user", "ok"])])).toEqual(one);
    expect(after(twice, [turn(["user", "ok"]), turn(["user", "ok"])])).toEqual([]);
  });

  it("keeps several queued messages in order, retiring only the one whose row arrived", () => {
    const queued = ["first", "second", "third"].reduce<PendingEcho[]>((echoes, text) => send(echoes, text), []);
    expect(texts(after(queued, [turn(["user", "second"])]))).toEqual(["first", "third"]);
  });

  it("does not take an assistant or unknown row with the same text as the message", () => {
    const sent = send([], "go");
    expect(after(sent, [turn(["user", "x"], ["assistant", "go"], ["unknown", "go"])])).toEqual(sent);
  });

  it("has nothing to keep when nothing is pending", () => {
    expect(after([], [turn(["user", "go"])])).toEqual([]);
  });
});

describe("stillPending, for a page asked for before the send", () => {
  // The screen showed nothing yet when "ok" was sent, and a read already on its way comes back
  // holding an "ok" said long ago: that is not this message's row (Codex, PR #3627 round 1).
  const OLD_OK = [turn(["user", "ok"], ["assistant", "sure"])];

  it("does not retire the echo, and counts what it held as already there", () => {
    const sent = send([], "ok");
    const kept = stillPending(sent, OLD_OK, READ_BEFORE_SEND);
    expect(texts(kept)).toEqual(["ok"]);
    expect(after(kept, OLD_OK)).toEqual(kept);
    expect(after(kept, [...OLD_OK, turn(["user", "ok"])])).toEqual([]);
  });

  it("holds what such a page showed against every identical echo", () => {
    const twice = stillPending(send(send([], "ok"), "ok"), OLD_OK, READ_BEFORE_SEND);
    expect(texts(after(twice, [...OLD_OK, turn(["user", "ok"])]))).toEqual(["ok"]);
    expect(after(twice, [...OLD_OK, turn(["user", "ok"]), turn(["user", "ok"])])).toEqual([]);
  });

  it("never lowers a baseline the screen already set", () => {
    const screen = [turn(["user", "ok"]), turn(["user", "ok"])];
    const kept = stillPending(send([], "ok", screen), OLD_OK, READ_BEFORE_SEND);
    expect(after(kept, screen)).toEqual(kept);
  });

  it("treats only a later read as one made after the send", () => {
    const sent = send([], "go");
    expect(stillPending(sent, [turn(["user", "go"])], READ_BEFORE_SEND - 1)).toHaveLength(1);
    expect(stillPending(sent, [turn(["user", "go"])], READ_AFTER_SEND)).toHaveLength(0);
  });
});

describe("stillPending, when the new row's arrival evicts an older turn (#4194)", () => {
  const oldOk = turnAt("t1", ["user", "ok"], ["assistant", "sure"]);
  const running = turnAt("t2", ["user", "go"], ["assistant", "on it"]);

  it("retires a mid-turn message whose row lands as the older identical one leaves the page", () => {
    const sent = send([], "ok", [oldOk, running]);
    const grown = turnAt("t2", ["user", "go"], ["assistant", "on it"], ["user", "ok"]);
    expect(after(sent, [grown])).toEqual([]);
  });

  it("retires a message that opens a new turn as the older identical one leaves the page", () => {
    const sent = send([], "ok", [oldOk, running]);
    expect(after(sent, [running, turnAt("t3", ["user", "ok"])])).toEqual([]);
  });

  it("is still not retired by eviction alone", () => {
    const sent = send([], "ok", [oldOk, running]);
    expect(after(sent, [turnAt("t2", ["user", "go"], ["assistant", "on it"], ["tool", "Bash"])])).toEqual(sent);
  });
});

describe("stillPending, over the sequences Codex review found (PR #4196 round 1)", () => {
  it("is not retired by a row a page asked for before the send brought in, once the marked turn left", () => {
    const start = turnAt("t1", ["user", "start"]);
    const earlier = turnAt("t2", ["user", "ok"]);
    const sent = send([], "ok", [start]);
    const held = stillPending(sent, [earlier], READ_BEFORE_SEND);
    expect(after(held, [turnAt("t2", ["user", "ok"], ["assistant", "progress"])])).toHaveLength(1);
  });

  it("retires on a new turn whose prompt shares a long head with the one it evicts", () => {
    const head = "x".repeat(120);
    const sent = send([], `${head}B`, [turn(["user", `${head}A`], ["assistant", "long answer"])]);
    expect(after(sent, [turn(["user", `${head}B`])])).toEqual([]);
  });

  it("retires the second of two identical messages when its turn evicts the first one's", () => {
    const twice = send(send([], "ok"), "ok");
    const one = after(twice, [turnAt("t1", ["user", "ok"], ["assistant", "long answer"])]);
    expect(texts(one)).toEqual(["ok"]);
    expect(after(one, [turnAt("t2", ["user", "ok"])])).toEqual([]);
  });

  it("retires the second of two identical messages after a read made between them retired the first", () => {
    const first = send([], "ok");
    const both = withSent(first, "ok", [], READ_AFTER_SEND);
    const firstRow = [turnAt("t1", ["user", "ok"])];
    const one = stillPending(both, firstRow, READ_AFTER_SEND);
    expect(texts(one)).toEqual(["ok"]);
    expect(stillPending(one, [...firstRow, turnAt("t2", ["user", "ok"])], READ_AFTER_SEND + 1)).toEqual([]);
  });

  it("is not retired when an untimed turn that does not say it is evicted from in front of one that does (round 2)", () => {
    const head = "x".repeat(120);
    const sent = send([], `${head}B`, [turn(["user", `${head}A`]), turn(["user", `${head}B`])]);
    expect(after(sent, [turn(["user", `${head}B`], ["assistant", "long answer"])])).toHaveLength(1);
  });

  it("is not retired when an untimed turn sharing a prompt, but not this row, is evicted (round 2)", () => {
    const sent = send([], "ok", [turn(["user", "start"]), turn(["user", "start"], ["user", "ok"])]);
    expect(after(sent, [turn(["user", "start"], ["user", "ok"], ["assistant", "more"])])).toHaveLength(1);
  });

  it("retires two different messages whose untimed turns share an identity, arriving together (round 3)", () => {
    const head = "x".repeat(120);
    const both = send(send([], `${head}A`), `${head}B`);
    expect(after(both, [turn(["user", `${head}A`]), turn(["user", `${head}B`])])).toEqual([]);
  });

  it("is not retired by a row shown before the send, after an older page replaced it on screen (round 4)", () => {
    const older = [turnAt("t1", ["user", "ok"], ["assistant", "long answer"]), turnAt("t2", ["user", "go"])];
    const newer = [turnAt("t2", ["user", "go"], ["user", "ok"])];
    const shown = withShown(withShown(new Map(), newer), older);
    const sent = withSent([], "ok", older, READ_BEFORE_SEND, shown);
    expect(after(sent, newer)).toHaveLength(1);
  });

  it("stays pending when an untimed turn with the same prompt was shown earlier and evicted (accepted limit)", () => {
    const shown = withShown(withShown(new Map(), [turn(["user", "ok"])]), [turn(["user", "go"])]);
    const sent = withSent([], "ok", [turn(["user", "go"])], READ_BEFORE_SEND, shown);
    expect(after(sent, [turn(["user", "go"]), turn(["user", "ok"])])).toHaveLength(1);
  });

  it("gives a row to the oldest of identical messages, leaving the newest pending", () => {
    const both = withSent(send([], "ok"), "ok", [], READ_AFTER_SEND);
    const left = stillPending(both, [turnAt("t1", ["user", "ok"])], READ_AFTER_SEND + 1);
    expect(left.map((echo) => echo.lastReadBefore)).toEqual([READ_AFTER_SEND]);
  });

  it("stays pending, rather than retiring early, when an untimed twin's eviction renames the turns", () => {
    const sent = send([], "ok", [turn(["user", "ok"]), turn(["user", "ok"])]);
    expect(after(sent, [turn(["user", "ok"], ["assistant", "more"])])).toHaveLength(1);
  });
});

describe("turnEnded", () => {
  it("is an end exactly when a running or waiting session settles", () => {
    const ends = STATUSES.flatMap((before) => STATUSES.filter((now) => turnEnded(before, now)).map((now) => `${before}->${now}`));
    expect(ends).toEqual(["working->done", "working->idle", "blocked->done", "blocked->idle"]);
  });
});
