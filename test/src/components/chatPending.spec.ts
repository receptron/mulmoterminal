import { describe, it, expect } from "vitest";
import { stillPending, turnEnded, userRowsSaying, withSent, type PendingEcho } from "../../../src/components/chatPending";
import type { AttentionStatus } from "../../../src/components/attentionStatus";
import type { TranscriptRowKind, TranscriptTurn } from "../../../common/transcriptView";

const turn = (...rows: [TranscriptRowKind, string][]): TranscriptTurn => ({ at: null, rows: rows.map(([kind, text]) => ({ kind, text })) });
const STATUSES: AttentionStatus[] = ["working", "blocked", "done", "idle"];

describe("userRowsSaying", () => {
  it("counts user rows with the text across turns, ignoring surrounding whitespace", () => {
    const turns = [turn(["user", "go"], ["assistant", "go"]), turn(["user", " go\n"]), turn(["unknown", "go"], ["tool", "go"])];
    expect(userRowsSaying(turns, "go")).toBe(2);
  });

  it("is zero for no turns, a turn with no rows, or text nobody said", () => {
    expect(userRowsSaying([], "go")).toBe(0);
    expect(userRowsSaying([turn()], "go")).toBe(0);
    expect(userRowsSaying([turn(["user", "gone"])], "go")).toBe(0);
  });
});

describe("withSent / stillPending", () => {
  it("keeps an echo while the transcript changes without its row — the mid-turn send (#3626)", () => {
    const sent = withSent([], "also do this", [turn(["user", "start"])]);
    const moved = [turn(["user", "start"], ["assistant", "working on it"], ["tool", "Bash"])];
    expect(stillPending(sent, moved)).toEqual(sent);
  });

  it("retires the echo once its user row appears", () => {
    const sent = withSent([], "go", []);
    expect(stillPending(sent, [turn(["user", "go"])])).toEqual([]);
  });

  it("is not retired by the same words said before it was sent", () => {
    const before = [turn(["user", "ok"], ["assistant", "done"])];
    const sent = withSent([], "ok", before);
    expect(sent).toEqual([{ text: "ok", seenBefore: 1 }]);
    expect(stillPending(sent, before)).toEqual(sent);
    expect(stillPending(sent, [...before, turn(["user", "ok"])])).toEqual([]);
  });

  it("retires two identical messages one row at a time", () => {
    const twice = withSent(withSent([], "ok", []), "ok", []);
    expect(twice.map((echo) => echo.seenBefore)).toEqual([0, 1]);
    expect(stillPending(twice, [turn(["user", "ok"])])).toEqual([{ text: "ok", seenBefore: 1 }]);
    expect(stillPending(twice, [turn(["user", "ok"]), turn(["user", "ok"])])).toEqual([]);
  });

  it("keeps several queued messages in order, retiring only the one whose row arrived", () => {
    const queued = ["first", "second", "third"].reduce<PendingEcho[]>((echoes, text) => withSent(echoes, text, []), []);
    expect(stillPending(queued, [turn(["user", "second"])]).map((echo) => echo.text)).toEqual(["first", "third"]);
  });

  it("does not take an assistant or unknown row with the same text as the message", () => {
    const sent = withSent([], "go", []);
    expect(stillPending(sent, [turn(["user", "x"], ["assistant", "go"], ["unknown", "go"])])).toEqual(sent);
  });

  it("has nothing to keep when nothing is pending", () => {
    expect(stillPending([], [turn(["user", "go"])])).toEqual([]);
  });
});

describe("turnEnded", () => {
  it("is an end exactly when a running or waiting session settles", () => {
    const ends = STATUSES.flatMap((before) => STATUSES.filter((now) => turnEnded(before, now)).map((now) => `${before}->${now}`));
    expect(ends).toEqual(["working->done", "working->idle", "blocked->done", "blocked->idle"]);
  });
});
