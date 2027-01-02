// @vitest-environment node
import { describe, expect, it } from "vitest";
import { takeCompleteLines, timedTurnBoundaries } from "../../../../server/agents/codex/codex-activity.js";
import { boundariesIn, lastBoundaryBefore, type ReadSlice } from "../../../../server/session/activity/codex-rollout-scan.js";

const event = (type: string, second = 0) =>
  `${JSON.stringify({ timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(), type: "event_msg", payload: { type } })}\n`;
const item = (text: string) => `${JSON.stringify({ type: "response_item", payload: { text } })}\n`;

const readerOf = (content: string): ReadSlice => {
  const bytes = Buffer.from(content);
  return async (from, to) => (to > bytes.length ? null : bytes.subarray(from, to).toString("utf8"));
};

// Seeded, so a failure names a case that can be run again.
const SEEDS = Array.from({ length: 300 }, (_, seed) => seed);
const randomOf = (seed: number) => {
  let state = seed;
  return (below: number): number => {
    state = (state + 0x6d2b79f5) | 0;
    const mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    const spread = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((spread ^ (spread >>> 14)) >>> 0) % below;
  };
};
const rolloutOf = (random: (below: number) => number): Buffer => {
  const rows = [
    () => event("task_started", random(60)),
    () => event("task_complete", random(60)),
    () => event("turn_aborted", random(60)),
    () => event("token_count"),
    () => item("x".repeat(random(400))),
    () => item("日本語𠮷".repeat(random(20))),
    () => item('"type":"task_started"\n'),
    () => "not json\n",
    () => "\n",
    () => `${event("task_complete", random(60)).trimEnd()}\r\n`,
  ];
  const whole = Buffer.from(Array.from({ length: random(14) }, () => rows[random(rows.length)]?.() ?? "").join(""));
  return random(2) ? whole : whole.subarray(0, random(whole.length + 1));
};

describe("a rollout read in chunks", () => {
  it.each(SEEDS)("tells what one read of the whole would, seed %i", async (seed) => {
    const random = randomOf(seed);
    const bytes = rolloutOf(random);
    const from = random(bytes.length + 1);
    const chunk = 1 + random(random(2) ? 12 : 600);
    const readSlice: ReadSlice = async (start, end) => bytes.subarray(start, end).toString("utf8");

    const skipped = takeCompleteLines("", bytes.subarray(0, from).toString("utf8"));
    const last = await lastBoundaryBefore(readSlice, from, chunk);
    expect(last?.last).toEqual(timedTurnBoundaries(skipped.lines).at(-1));

    const appended = takeCompleteLines(skipped.pending, bytes.subarray(from).toString("utf8"));
    const read = await boundariesIn(readSlice, { from, to: bytes.length }, last?.pending ?? "", chunk);
    expect(read?.boundaries).toEqual(timedTurnBoundaries(appended.lines));
    expect(read?.pending.trim() === "").toBe(appended.pending.trim() === "");
  });
});

describe("lastBoundaryBefore", () => {
  it("finds the start of a turn many chunks long, and reads no further back than that", async () => {
    const before = item("old").repeat(1000);
    const content = before + event("task_started") + item("work").repeat(1000);
    const reads: number[] = [];
    const read = readerOf(content);
    const found = await lastBoundaryBefore((from, to) => (reads.push(from), read(from, to)), content.length, 500);
    expect(found?.last?.boundary).toBe("started");
    expect(reads.length).toBeGreaterThan(50);
    expect(Math.min(...reads)).toBeGreaterThan(before.length - 500);
  });

  it("keeps the record the offset falls inside of, when it is longer than a chunk", async () => {
    const torn = item("y".repeat(3000)).slice(0, 2500);
    const content = event("task_complete") + torn;
    expect(await lastBoundaryBefore(readerOf(content), content.length, 100)).toMatchObject({ last: { boundary: "completed" }, pending: torn });
  });

  it("has neither for an empty range", async () => {
    expect(await lastBoundaryBefore(readerOf(""), 0)).toEqual({ last: undefined, pending: "" });
  });

  it("is null when the file does not hold the range", async () => {
    expect(await lastBoundaryBefore(readerOf(event("task_started")), 10_000, 100)).toBeNull();
  });
});

describe("boundariesIn", () => {
  it("is null when the file turns out shorter midway, with nothing told of what was read", async () => {
    const content = event("task_started") + item("z".repeat(500));
    expect(await boundariesIn(readerOf(content), { from: 0, to: content.length + 200 }, "", 150)).toBeNull();
  });

  it("keeps what was carried when there is nothing to read", async () => {
    expect(await boundariesIn(readerOf(""), { from: 0, to: 0 }, "half")).toEqual({ boundaries: [], pending: "half" });
  });
});
