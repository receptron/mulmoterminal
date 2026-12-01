import { describe, it, expect } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import type { Clip, TimedText } from "../../../plugins/editVideo/edit";
import { afterClip, clipOffsets, editLength, formatTime, locate, nextStep, outputTimeAt, startsAfterEnd, textsAt } from "../../../plugins/editVideo/timeline";

const SAMPLES = 300;
const PROBES = 40;
const CLOSE_DIGITS = 9;

const clip = (start: number, end: number, speed = 1): Clip => ({ start, end, speed });

/** Clips anywhere in a ten-minute source, overlapping and out of order as an edit may have them. */
function generatedClips(seed: number): Clip[] {
  const random = seededRandom(seed);
  return Array.from({ length: 1 + random.below(8) }, () => {
    const start = random.below(6000) / 10;
    return clip(start, start + (1 + random.below(300)) / 10, random.pick([0.25, 0.5, 1, 1.5, 2, 4]));
  });
}

describe("the edited timeline", () => {
  const clips = [clip(10, 20), clip(0, 4, 2), clip(30, 31, 0.5)];

  it("lasts the sum of each clip's length over its speed, and starts each clip where the last ended", () => {
    expect(editLength(clips)).toBe(14);
    expect(clipOffsets(clips)).toEqual([0, 10, 12]);
    expect(editLength([])).toBe(0);
    expect(clipOffsets([])).toEqual([]);
  });

  it("finds the clip and source time at an output time, the later clip at a boundary, and holds the ends", () => {
    expect(locate(clips, 5)).toEqual({ index: 0, sourceTime: 15 });
    expect(locate(clips, 10)).toEqual({ index: 1, sourceTime: 0 });
    expect(locate(clips, 11)).toEqual({ index: 1, sourceTime: 2 });
    expect(locate(clips, 13)).toEqual({ index: 2, sourceTime: 30.5 });
    expect(locate(clips, -1)).toEqual({ index: 0, sourceTime: 10 });
    expect(locate(clips, 99)).toEqual({ index: 2, sourceTime: 31 });
    expect(locate([], 3)).toEqual({ index: 0, sourceTime: 0 });
  });

  it("maps a source time in a clip back to the output time, holding a time outside the clip at its edge", () => {
    expect(outputTimeAt(clips, { index: 1, sourceTime: 2 })).toBe(11);
    expect(outputTimeAt(clips, { index: 0, sourceTime: 5 })).toBe(0);
    expect(outputTimeAt(clips, { index: 2, sourceTime: 40 })).toBe(14);
    expect(outputTimeAt(clips, { index: 7, sourceTime: 1 })).toBe(0);
  });

  it("round-trips any output time, and moves forward through the clips as the output time does", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seed).forEach((seed) => {
      const generated = generatedClips(seed);
      const length = editLength(generated);
      const random = seededRandom(seed + SAMPLES);
      const times = Array.from({ length: PROBES }, () => random.fraction() * length).sort((a, b) => a - b);
      const positions = times.map((time) => locate(generated, time));
      times.forEach((time, at) => expect(outputTimeAt(generated, positions[at] ?? { index: 0, sourceTime: 0 })).toBeCloseTo(time, CLOSE_DIGITS));
      positions.slice(1).forEach((position, at) => expect(position.index, `seed ${seed}`).toBeGreaterThanOrEqual(positions[at]?.index ?? 0));
      positions.forEach((position) => {
        const held = generated[position.index];
        expect(held && position.sourceTime >= held.start && position.sourceTime <= held.end, `seed ${seed}`).toBe(true);
      });
    });
  });

  it("round-trips a source time inside a clip", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seed).forEach((seed) => {
      const generated = generatedClips(seed);
      const random = seededRandom(seed + 2 * SAMPLES);
      const index = random.below(generated.length);
      const held = generated[index] ?? clip(0, 1);
      // Strictly inside: the clip's end is the next clip's start on the timeline, so it locates there.
      const sourceTime = held.start + (held.end - held.start) * (0.01 + 0.98 * random.fraction());
      const back = locate(generated, outputTimeAt(generated, { index, sourceTime }));
      expect(back.index, `seed ${seed}`).toBe(index);
      expect(back.sourceTime).toBeCloseTo(sourceTime, CLOSE_DIGITS);
    });
  });
});

describe("textsAt", () => {
  const texts: TimedText[] = [
    { text: "a", start: 0, end: 2, position: "bottom" },
    { text: "b", start: 1, end: 3, position: "top" },
  ];

  it("shows a text from its start up to, not including, its end", () => {
    expect(textsAt(texts, 0).map((text) => text.text)).toEqual(["a"]);
    expect(textsAt(texts, 1.5).map((text) => text.text)).toEqual(["a", "b"]);
    expect(textsAt(texts, 2).map((text) => text.text)).toEqual(["b"]);
    expect(textsAt(texts, 3)).toEqual([]);
  });
});

describe("the player's next step", () => {
  const clips = [clip(10, 20), clip(0, 4, 2)];

  it("plays on inside a clip, jumps to the next clip's start at its speed past the end, and ends after the last", () => {
    expect(nextStep(clips, 0, 19.9)).toEqual({ kind: "play" });
    expect(nextStep(clips, 0, 20)).toEqual({ kind: "seek", index: 1, sourceTime: 0, speed: 2 });
    expect(nextStep(clips, 1, 4.2)).toEqual({ kind: "end" });
    expect(nextStep(clips, 5, 0)).toEqual({ kind: "end" });
    expect(afterClip(clips, 0)).toEqual({ kind: "seek", index: 1, sourceTime: 0, speed: 2 });
    expect(afterClip(clips, 1)).toEqual({ kind: "end" });
  });
});

describe("formatTime", () => {
  it.each([
    [0, "0:00.0"],
    [5.04, "0:05.0"],
    [65.36, "1:05.4"],
    [59.96, "1:00.0"],
    [3600, "1:00:00.0"],
    [3725.5, "1:02:05.5"],
    [-3, "0:00.0"],
  ])("writes %s s as %s", (seconds, text) => {
    expect(formatTime(seconds)).toBe(text);
  });
});

describe("startsAfterEnd", () => {
  const at = (start: number, end: number): TimedText => ({ text: "t", start, end, position: "bottom" });

  it("is true for a text starting at or after the edit's end", () => {
    expect(startsAfterEnd(at(12, 14), 12)).toBe(true);
    expect(startsAfterEnd(at(20, 21), 12)).toBe(true);
    expect(startsAfterEnd(at(0, 1), 0)).toBe(true);
  });

  it("is false for a text starting before the end, even one running past it", () => {
    expect(startsAfterEnd(at(11.99, 14), 12)).toBe(false);
    expect(startsAfterEnd(at(0, 3), 12)).toBe(false);
  });
});
