// @vitest-environment node
//
// What a turn too long for one reply gives up, and what it keeps (#4249).
import { describe, it, expect } from "vitest";
import { emptyTurnBoundary } from "../../../../server/session/transcript/turn-boundary";
import { TRANSCRIPT_MAX_BYTES, emptyTranscriptScan, foldTranscriptView, transcriptViewOf } from "../../../../server/session/transcript/transcript-view.js";
import type { TranscriptTurn, TranscriptView } from "../../../../common/transcriptView.js";

const record = (type: "user" | "assistant", content: unknown) => ({ type, timestamp: "2026-08-18T00:00:00.000Z", message: { role: type, content } });
const userRecord = (text: string) => record("user", text);
const assistantRecord = (content: unknown[]) => record("assistant", content);
const toolResultRecord = (content: string) => record("user", [{ type: "tool_result", tool_use_id: "toolu_01", content }]);

const scanOf = (records: Record<string, unknown>[]) => {
  const scan = emptyTranscriptScan();
  const boundary = emptyTurnBoundary();
  records.forEach((entry) => foldTranscriptView(scan, entry, boundary));
  return scan;
};
const viewOf = (records: Record<string, unknown>[]): TranscriptView => transcriptViewOf(scanOf(records), false);

function okView(view: TranscriptView) {
  if (view.status !== "ok") throw new Error("expected an ok view");
  return view;
}

describe("a newest turn too big to send (#4249)", () => {
  const viewBytes = (view: TranscriptView): number => Buffer.byteLength(JSON.stringify(view), "utf8");
  const toolStep = (label: string, chars: number) => [
    assistantRecord([{ type: "tool_use", id: label, name: `Tool-${label}` }]),
    toolResultRecord(`${label} ${"x".repeat(chars)}`),
  ];
  const say = (text: string) => assistantRecord([{ type: "text", text }]);
  const rowsOf = (records: Record<string, unknown>[]) => {
    const view = okView(viewOf(records));
    expect(view.turns).toHaveLength(1);
    expect(view.truncated).toBe(true);
    expect(viewBytes(view)).toBeLessThan(TRANSCRIPT_MAX_BYTES);
    return view.turns[0]?.rows ?? [];
  };

  it("leaves out the oldest tool rows, and keeps the prompt, everything said and the newest tool rows", () => {
    const steps = Array.from({ length: 400 }, (_, i) => [...toolStep(`${i}`, 800), ...(i % 100 === 0 ? [say(`note ${i}`)] : [])]).flat();
    const rows = rowsOf([userRecord("go"), ...steps, say("the final reply")]);
    expect(rows.filter((row) => row.kind !== "tool").map((row) => row.text)).toEqual(["go", "note 0", "note 100", "note 200", "note 300", "the final reply"]);
    const tools = rows.filter((row) => row.kind === "tool" && row.omitted === undefined);
    expect(tools.at(-1)?.text).toMatch(/^399 x+$/);
    expect(rows.some((row) => row.clipped)).toBe(false);
    // The count is the rows that are really gone, and the mark stands where they were.
    expect(rows[1]).toEqual({ kind: "tool", text: expect.stringContaining(`${800 - tools.length}`), omitted: 800 - tools.length });
    expect(rows.filter((row) => row.omitted !== undefined)).toHaveLength(1);
  });

  it("keeps every other row, whole and in its place", () => {
    const records = [
      userRecord("go"),
      ...Array.from({ length: 400 }, (_, i) => [...toolStep(`${i}`, 800), ...(i % 7 === 0 ? [say(`note ${i}`)] : [])]).flat(),
      say("done"),
    ];
    const all = scanOf(records).turns[0]?.rows ?? [];
    const rows = rowsOf(records);
    const mark = rows.find((row) => row.omitted !== undefined);
    const dropped = new Set(all.filter((row) => row.kind === "tool").slice(0, mark?.omitted));
    expect(dropped.size).toBeGreaterThan(0);
    const first = all.findIndex((row) => dropped.has(row));
    expect(rows).toEqual([...all.slice(0, first), mark, ...all.slice(first).filter((row) => !dropped.has(row))]);
  });

  it("never marks a row clipped that it sends whole", () => {
    const whole = Array.from({ length: 400 }, (_, spare) => spare).filter((spare) => {
      const rows = rowsOf([userRecord("go"), say("a".repeat(TRANSCRIPT_MAX_BYTES - 700 + spare)), say("ok"), say("b".repeat(1000)), say("done")]);
      return rows.some((row) => row.clipped && row.text === "ok");
    });
    expect(whole).toEqual([]);
  });

  it("leaves out no more than it has to", () => {
    const rows = rowsOf([userRecord("go"), ...Array.from({ length: 400 }, (_, i) => toolStep(`${i}`, 800)).flat(), say("done")]);
    const spare = TRANSCRIPT_MAX_BYTES - viewBytes({ status: "ok", turns: [{ at: null, rows }], truncated: true });
    // Each row is charged a little more than its JSON costs, so the slack grows with the rows kept.
    expect(spare).toBeLessThan(1000 + rows.length * 64);
  });

  it("keeps the end of the turn when what was SAID is too big by itself", () => {
    const rows = rowsOf([userRecord("go"), say("y".repeat(TRANSCRIPT_MAX_BYTES * 2)), say("the final reply")]);
    expect(rows.map((row) => row.text.slice(0, 15))).toEqual(["go", "y".repeat(15), "the final reply"]);
    expect(rows.map((row) => row.clipped)).toEqual([undefined, true, undefined]);
  });

  it("keeps the final reply whole wherever the room for the rows before it runs out", () => {
    // Every offset around a row boundary: a cut landing with no room left still leaves an empty row.
    const lost = Array.from({ length: 400 }, (_, spare) => spare).filter((spare) => {
      const rows = rowsOf([userRecord("go"), say("a".repeat(TRANSCRIPT_MAX_BYTES - 600 + spare)), say("b".repeat(5000)), say("the final reply")]);
      return rows.at(-1)?.text !== "the final reply";
    });
    expect(lost).toEqual([]);
  });

  it("still says how many tool rows went when what was said has to be cut too", () => {
    const tool = toolStep("1", 800);
    const huge = say("a".repeat(TRANSCRIPT_MAX_BYTES * 2));
    const marks = (records: Record<string, unknown>[]) => rowsOf(records).map((row) => row.omitted ?? (row.clipped ? "cut" : "whole"));
    expect(marks([userRecord("go"), huge, ...tool, say("done")])).toEqual(["whole", "cut", 2, "whole"]);
    expect(marks([userRecord("go"), ...tool, huge])).toEqual(["whole", 2, "cut"]);
    expect(marks([userRecord("go"), huge, ...tool])).toEqual(["whole", "cut", 2]);
    expect(marks([userRecord("p".repeat(TRANSCRIPT_MAX_BYTES * 2)), ...tool])).toEqual(["cut", 2]);
  });

  it("never leaves rows out of what was said without a row that says so", () => {
    const unmarked = Array.from({ length: 400 }, (_, spare) => spare).filter((spare) => {
      const rows = rowsOf([userRecord("go"), say("a".repeat(TRANSCRIPT_MAX_BYTES - 600 + spare)), say("b".repeat(10_000)), say("done")]);
      return !rows.some((row) => row.clipped);
    });
    expect(unmarked).toEqual([]);
  });

  it("does not give up a tool row to pay for a longer count than the one it writes", () => {
    const omitted = Array.from({ length: 5000 }, (_, i) => i).flatMap((short) => {
      const turn: TranscriptTurn = {
        at: null,
        rows: [
          { kind: "user", text: "go" },
          ...Array.from({ length: 10 }, () => ({ kind: "tool" as const, text: "x".repeat(4000) })),
          { kind: "assistant", text: "r".repeat(225_189 - short) },
        ],
      };
      const view = transcriptViewOf({ turns: [turn], lines: 0, truncated: false }, false);
      return view.status === "ok" ? (view.turns[0]?.rows ?? []).flatMap((row) => row.omitted ?? []) : [];
    });
    expect(new Set(omitted)).toEqual(new Set([1]));
  });

  it("does not let an enormous prompt take the room of the reply", () => {
    const rows = rowsOf([userRecord("p".repeat(TRANSCRIPT_MAX_BYTES * 2)), say("the final reply")]);
    expect(rows.map((row) => row.clipped)).toEqual([true, undefined]);
    expect(rows[1]?.text).toBe("the final reply");
  });

  it("shares the room evenly when the prompt and the reply are both enormous", () => {
    const rows = rowsOf([userRecord("p".repeat(TRANSCRIPT_MAX_BYTES * 2)), say("z".repeat(TRANSCRIPT_MAX_BYTES * 2))]);
    expect(rows.map((row) => row.clipped)).toEqual([true, true]);
    rows.forEach((row) => expect(row.text.length / TRANSCRIPT_MAX_BYTES).toBeCloseTo(0.5, 2));
  });

  it("does not let an enormous final reply take the room of what led to it", () => {
    const rows = rowsOf([userRecord("go"), say("a".repeat(100_000)), say("z".repeat(TRANSCRIPT_MAX_BYTES * 2))]);
    expect(rows[1]).toEqual({ kind: "assistant", text: "a".repeat(100_000) });
    expect(rows[2]?.clipped).toBe(true);
    expect(rows[2]?.text.length).toBeGreaterThan(TRANSCRIPT_MAX_BYTES / 2);
  });
});
