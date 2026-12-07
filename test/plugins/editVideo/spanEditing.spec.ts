import { describe, it, expect } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import { cutOutputRange, cutSpan, restoreSpan } from "../../../plugins/editVideo/spanEditing";
import { MAX_CLIPS, type Clip, type VideoEdit } from "../../../plugins/editVideo/edit";
import { clipLength, clipOffsets, editLength, locate, outputTimeOfSpan } from "../../../plugins/editVideo/timeline";

const edit = (clips: Clip[]): VideoEdit => ({ videoPath: "/v/talk.mp4", clips, texts: [{ text: "Hi", start: 0, end: 1, position: "bottom" }] });
const clip = (start: number, end: number, speed = 1): Clip => ({ start, end, speed });

describe("cutSpan", () => {
  it("takes the span out of the clip that plays it, keeping both sides at its speed", () => {
    expect(cutSpan(edit([clip(0, 10, 2)]), 3, 5).clips).toEqual([clip(0, 3, 2), clip(5, 10, 2)]);
  });

  it("cuts across several clips, and drops a clip the span covers", () => {
    expect(cutSpan(edit([clip(0, 4), clip(4, 6), clip(6, 10)]), 3, 7).clips).toEqual([clip(0, 3), clip(7, 10)]);
  });

  it("cuts every clip that plays the span, wherever it is in the edit", () => {
    expect(cutSpan(edit([clip(10, 20), clip(0, 15)]), 12, 14).clips).toEqual([clip(10, 12), clip(14, 20), clip(0, 12), clip(14, 15)]);
  });

  it("leaves the text alone", () => {
    expect(cutSpan(edit([clip(0, 10)]), 1, 2).texts).toEqual(edit([]).texts);
  });

  it.each([
    ["a span no clip plays", 20, 30],
    ["an empty span", 3, 3],
    ["a backwards span", 5, 3],
    ["a span that is not a number", Number.NaN, 3],
    ["a span to infinity", 0, Number.POSITIVE_INFINITY],
  ])("changes nothing for %s", (_name, start, end) => {
    const before = edit([clip(0, 10)]);
    expect(cutSpan(before, start, end).clips).toEqual(before.clips);
  });

  it("never cuts the last of the edit", () => {
    const before = edit([clip(2, 4)]);
    expect(cutSpan(before, 0, 10)).toBe(before);
  });

  it("refuses a cut that would split past the clip limit", () => {
    const many = edit(Array.from({ length: MAX_CLIPS }, (_unused, at) => clip(at * 10, at * 10 + 5)));
    expect(cutSpan(many, 1, 2)).toBe(many);
  });

  it("leaves no sliver shorter than a hundredth of a second", () => {
    expect(cutSpan(edit([clip(0, 10)]), 0.004, 5).clips).toEqual([clip(5, 10)]);
  });
});

describe("restoreSpan", () => {
  it("puts a cut part back between its neighbours, as one clip with them", () => {
    expect(restoreSpan(edit([clip(0, 3), clip(5, 10)]), 3, 5).clips).toEqual([clip(0, 10)]);
  });

  it("brings back only what no clip plays", () => {
    expect(restoreSpan(edit([clip(0, 4), clip(8, 10)]), 2, 9).clips).toEqual([clip(0, 10)]);
  });

  it("joins a piece only to a neighbour at normal speed", () => {
    expect(restoreSpan(edit([clip(0, 3, 2), clip(5, 10)]), 3, 5).clips).toEqual([clip(0, 3, 2), clip(3, 10)]);
  });

  it("keeps two clips the user split apart as two", () => {
    expect(restoreSpan(edit([clip(0, 5), clip(5, 8), clip(9, 10)]), 8, 9).clips).toEqual([clip(0, 5), clip(5, 10)]);
  });

  it("puts a piece before the first clip when nothing comes before it in the source", () => {
    expect(restoreSpan(edit([clip(5, 10)]), 1, 2).clips).toEqual([clip(1, 2), clip(5, 10)]);
  });

  it("puts a piece after the clip that ends closest before it, in a reordered edit", () => {
    expect(restoreSpan(edit([clip(20, 30), clip(0, 5)]), 6, 8).clips).toEqual([clip(20, 30), clip(0, 5), clip(6, 8)]);
  });

  it("changes nothing when every part is already played", () => {
    const before = edit([clip(0, 10)]);
    expect(restoreSpan(before, 2, 3)).toBe(before);
  });

  it.each([
    ["an empty span", 3, 3],
    ["a backwards span", 5, 3],
    ["a span that is not a number", 1, Number.NaN],
  ])("changes nothing for %s", (_name, start, end) => {
    const before = edit([clip(0, 1)]);
    expect(restoreSpan(before, start, end)).toBe(before);
  });

  it("undoes a cut of a line: the span plays again, at the same place in the edit", () => {
    const before = edit([clip(0, 4), clip(6, 12)]);
    const cut = cutSpan(before, 8, 9);
    expect(outputTimeOfSpan(cut.clips, 8, 9)).toBeNull();
    const back = restoreSpan(cut, 8, 9);
    expect(back.clips).toEqual(before.clips);
  });
});

describe("cutOutputRange", () => {
  it("cuts a range inside one clip, by the edit's time at the clip's speed", () => {
    // Output 1..2 of a 2x clip from 10 is source 12..14.
    expect(cutOutputRange(edit([clip(10, 20, 2)]), 1, 2).clips).toEqual([clip(10, 12, 2), clip(14, 20, 2)]);
  });

  it("cuts across clips, each losing only its own part, and drops a clip it covers", () => {
    // Output: 0..4 is clip A, 4..6 clip B, 6..10 clip C.
    expect(cutOutputRange(edit([clip(0, 4), clip(20, 22), clip(30, 34)]), 3, 7).clips).toEqual([clip(0, 3), clip(31, 34)]);
  });

  it("keeps a source the edit plays twice where the range is not", () => {
    // The same source 0..5 played twice; the range covers only the first.
    expect(cutOutputRange(edit([clip(0, 5), clip(0, 5)]), 1, 2).clips).toEqual([clip(0, 1), clip(2, 5), clip(0, 5)]);
  });

  it("never cuts the last of the edit", () => {
    const whole = edit([clip(0, 5)]);
    expect(cutOutputRange(whole, 0, 5)).toBe(whole);
  });

  it("cuts a short range in a slow clip, covering at least a step of the source rather than nothing", () => {
    // Output 1.00..1.02 of a 0.25x clip is 0.005 s of source, less than the edit's 0.01 s step.
    expect(cutOutputRange(edit([clip(0, 10, 0.25)]), 1, 1.02).clips).toEqual([clip(0, 0.25, 0.25), clip(0.26, 10, 0.25)]);
  });

  it("rounds each end to the nearest step of the source, not outward", () => {
    // 0.25x: output 1.001..1.031 is source 0.25025..0.25775, which rounds to 0.25..0.26.
    expect(cutOutputRange(edit([clip(0, 10, 0.25)]), 1.001, 1.031).clips).toEqual([clip(0, 0.25, 0.25), clip(0.26, 10, 0.25)]);
    // Output 1.03..1.07 is source 0.2575..0.2675: 0.26..0.27, not widened to 0.25..0.27.
    expect(cutOutputRange(edit([clip(0, 10, 0.25)]), 1.03, 1.07).clips).toEqual([clip(0, 0.26, 0.25), clip(0.27, 10, 0.25)]);
  });

  it("cuts the clip's last step when a short range there rounds to the clip's end", () => {
    // 0.25x: output 3.98..3.99 is source 0.995..0.9975, both rounding to the clip's end at 1.
    expect(cutOutputRange(edit([clip(0, 1, 0.25), clip(5, 6)]), 3.98, 3.99).clips).toEqual([clip(0, 0.99, 0.25), clip(5, 6)]);
  });

  it("cuts only the part of the last step a clip ending off a step has", () => {
    // The agent may end a clip between steps: output 4.002..4.003 is source 1.0035..1.00375, in the step 1.00..1.01.
    expect(cutOutputRange(edit([clip(0, 1.004, 0.25)]), 4.002, 4.003).clips).toEqual([clip(0, 1, 0.25)]);
  });

  it("keeps a one-step remainder that the subtraction makes a hair short", () => {
    // 4x: output 0.52192..0.52196 is source 54.3877..54.3878, cutting the step 54.38..54.39 and leaving 54.39..54.4.
    expect(cutOutputRange(edit([clip(52.3, 54.4, 4)]), 0.52192, 0.52196).clips).toEqual([clip(52.3, 54.38, 4), clip(54.39, 54.4, 4)]);
  });

  it("cuts the clip's first step when a short range there rounds to the clip's start", () => {
    // 0.25x from 2: output 0.001..0.005 is source 2.00025..2.00125, both rounding to 2.
    expect(cutOutputRange(edit([clip(2, 3, 0.25)]), 0.001, 0.005).clips).toEqual([clip(2.01, 3, 0.25)]);
  });

  it("keeps whole steps where the range lands on them", () => {
    expect(cutOutputRange(edit([clip(10, 20)]), 2.3, 3.7).clips).toEqual([clip(10, 12.3), clip(13.7, 20)]);
  });

  it("leaves the text alone", () => {
    expect(cutOutputRange(edit([clip(0, 10)]), 1, 2).texts).toEqual(edit([]).texts);
  });

  it.each([
    ["past the end", 20, 30],
    ["empty", 3, 3],
    ["backwards", 5, 3],
    ["not a number", Number.NaN, 3],
  ])("changes nothing for a range %s", (_name, from, to) => {
    const before = edit([clip(0, 10)]);
    expect(cutOutputRange(before, from, to)).toBe(before);
  });
});

// Generated edits: clips of the source at mixed speeds, overlapping and out of order, and a range anywhere in the edit.
function generator(seed: number) {
  const random = seededRandom(seed);
  const next = random.fraction;
  const speeds = [0.25, 0.5, 1, 1.5, 2, 4];
  const time = (): number => Math.round(next() * 600) / 10;
  const oneClip = (): Clip => {
    const start = time();
    return clip(start, start + 0.5 + Math.round(next() * 200) / 10, random.pick(speeds));
  };
  return { next, clips: (): Clip[] => Array.from({ length: 1 + random.below(6) }, oneClip) };
}

describe("cutOutputRange over generated edits", () => {
  const CASES = 500;
  const TOLERANCE_S = 0.02;
  const STEP_S = 0.01;
  const FLOAT_S = 1e-9;
  // A step of the source (0.01 s) at the slowest generated speed (0.25x), with room for rounding.
  const CLEAR_OF_SLIVER_S = 0.05;
  const seed = 3892;

  it(`shortens the edit by the range and plays the same before it (seed ${seed})`, () => {
    const gen = generator(seed);
    const checked = Array.from({ length: CASES }).filter(() => {
      const before = edit(gen.clips());
      const length = editLength(before.clips);
      const from = gen.next() * length;
      const to = from + gen.next() * (length - from);
      const after = cutOutputRange(before, from, to);
      if (after === before) return false;
      // Each clip the range crosses is cut on the nearest source steps: off by at most a step there (half at each
      // end), or the one step it cuts when the piece rounds to nothing, stretched by the clip's speed.
      const offsets = clipOffsets(before.clips);
      const crossed = before.clips.filter((each, index) => {
        const start = offsets[index] ?? 0;
        return start < to && from < start + clipLength(each);
      });
      const allowance = crossed.reduce((sum, each) => sum + STEP_S / each.speed, 0);
      expect(Math.abs(length - editLength(after.clips) - (to - from))).toBeLessThanOrEqual(allowance + FLOAT_S);
      // A piece left before the range shorter than a sliver is dropped, as cutSpan drops one, so a point just before
      // the range may move by that piece: only points clear of it are compared.
      [0, 0.25, 0.5, 0.75]
        .map((share) => share * from)
        .filter((at) => from - at > CLEAR_OF_SLIVER_S)
        .forEach((at) => {
          const was = before.clips[locate(before.clips, at).index];
          const is = after.clips[locate(after.clips, at).index];
          expect(Math.abs(locate(after.clips, at).sourceTime - locate(before.clips, at).sourceTime)).toBeLessThan(TOLERANCE_S);
          expect(is?.speed).toBe(was?.speed);
        });
      return true;
    });
    expect(checked.length).toBeGreaterThan(CASES / 2);
  });
});
