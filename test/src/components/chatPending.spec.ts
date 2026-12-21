import { describe, it, expect } from "vitest";
import { pageMarkOf, stillPending, turnEnded, userRowsSayingAfter, withSent, type PendingEcho } from "../../../src/components/chatPending";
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

describe("userRowsSayingAfter", () => {
  it("counts user rows with the text across turns, ignoring surrounding whitespace", () => {
    const turns = [turn(["user", "go"], ["assistant", "go"]), turn(["user", " go\n"]), turn(["unknown", "go"], ["tool", "go"])];
    expect(userRowsSayingAfter(turns, null, "go")).toBe(2);
  });

  it("is zero for no turns, a turn with no rows, or text nobody said", () => {
    expect(userRowsSayingAfter([], null, "go")).toBe(0);
    expect(userRowsSayingAfter([turn()], null, "go")).toBe(0);
    expect(userRowsSayingAfter([turn(["user", "gone"])], null, "go")).toBe(0);
  });

  it("counts only what came after the mark: later turns, and later user rows of the marked turn", () => {
    const older = turnAt("t1", ["user", "go"]);
    const marked = turnAt("t2", ["user", "go"], ["assistant", "ok"]);
    const mark = pageMarkOf([older, marked]);
    expect(userRowsSayingAfter([older, marked], mark, "go")).toBe(0);
    const grown = turnAt("t2", ["user", "go"], ["assistant", "ok"], ["user", "go"]);
    expect(userRowsSayingAfter([older, grown, turnAt("t3", ["user", "go"])], mark, "go")).toBe(2);
  });

  it("counts every turn on the page once the marked turn has been evicted from the front", () => {
    const mark = pageMarkOf([turnAt("t1", ["user", "go"])]);
    expect(userRowsSayingAfter([turnAt("t2", ["user", "go"])], mark, "go")).toBe(1);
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

  it("raises the baseline of identical echoes in step, one per echo ahead", () => {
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

describe("turnEnded", () => {
  it("is an end exactly when a running or waiting session settles", () => {
    const ends = STATUSES.flatMap((before) => STATUSES.filter((now) => turnEnded(before, now)).map((now) => `${before}->${now}`));
    expect(ends).toEqual(["working->done", "working->idle", "blocked->done", "blocked->idle"]);
  });
});
