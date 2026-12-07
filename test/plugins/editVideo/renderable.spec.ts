import { describe, expect, it } from "vitest";
import { MAX_TIME_S } from "../../../plugins/editVideo/edit";
import { cutsOutside, renderableRanges, type SourceRange } from "../../../plugins/editVideo/renderable";
import { seededRandom } from "../../helpers/seededRandom";

const clip = (start: number, end: number, speed = 1) => ({ start, end, speed });

describe("renderableRanges", () => {
  it("keeps clips in source order as the ranges of the source to keep", () => {
    expect(renderableRanges([clip(1, 2), clip(5, 7)])).toEqual({
      ok: true,
      ranges: [
        { start_s: 1, end_s: 2 },
        { start_s: 5, end_s: 7 },
      ],
    });
  });

  it("joins clips that touch into one range", () => {
    expect(renderableRanges([clip(0, 1.5), clip(1.5, 3), clip(3, 4)])).toEqual({ ok: true, ranges: [{ start_s: 0, end_s: 4 }] });
  });

  it("refuses a clip at another speed", () => {
    expect(renderableRanges([clip(0, 1), clip(2, 3, 2)])).toEqual({ ok: false, reason: "speed" });
  });

  it.each([
    ["moved earlier", [clip(5, 6), clip(1, 2)]],
    ["overlapping", [clip(0, 2), clip(1.5, 3)]],
    ["the same part twice", [clip(1, 2), clip(1, 2)]],
    ["overlapping by far less than a frame", [clip(0, 0.3), clip(0.3 - 1e-9, 1)]],
  ])("refuses clips %s", (_name, clips) => {
    expect(renderableRanges(clips)).toEqual({ ok: false, reason: "order" });
  });

  it("takes a clip starting exactly where the one before ends, whatever float that end is", () => {
    const end = 0.1 + 0.2;
    expect(renderableRanges([clip(0, end), clip(end, 1)])).toEqual({ ok: true, ranges: [{ start_s: 0, end_s: 1 }] });
  });

  it("refuses no clips", () => {
    expect(renderableRanges([])).toEqual({ ok: false, reason: "empty" });
  });
});

describe("cutsOutside", () => {
  it("cuts before, between and after the ranges", () => {
    expect(
      cutsOutside([
        { start_s: 1, end_s: 2 },
        { start_s: 5, end_s: 7 },
      ]),
    ).toEqual([
      { start_s: 0, end_s: 1 },
      { start_s: 2, end_s: 5 },
      { start_s: 7, end_s: MAX_TIME_S },
    ]);
  });

  it("cuts nothing before a range at the start", () => {
    expect(cutsOutside([{ start_s: 0, end_s: 3 }])).toEqual([{ start_s: 3, end_s: MAX_TIME_S }]);
  });
});

const total = (ranges: readonly SourceRange[]) => ranges.reduce((sum, range) => sum + range.end_s - range.start_s, 0);

describe("an edit in source order (generated)", () => {
  it("keeps exactly the clips: kept and cut together cover the source once, the kept length is the clips' length", () => {
    const random = seededRandom(3893);
    Array.from({ length: 300 }).forEach(() => {
      const steps = Array.from({ length: 1 + random.below(30) }, () => ({ gap: random.below(3) === 0 ? 0 : random.below(500), length: 1 + random.below(800) }));
      const clips = steps.reduce<ReturnType<typeof clip>[]>((made, step) => {
        const start = (made.at(-1)?.end ?? 0) + step.gap / 100;
        return [...made, clip(start, start + step.length / 100)];
      }, []);
      const read = renderableRanges(clips);
      if (!read.ok) throw new Error(`refused ${JSON.stringify(clips)}`);
      const cuts = cutsOutside(read.ranges);
      expect(total(read.ranges)).toBeCloseTo(total(clips.map((each) => ({ start_s: each.start, end_s: each.end }))), 6);
      const pieces = [...read.ranges, ...cuts].sort((one, other) => one.start_s - other.start_s);
      pieces.forEach((piece, index) => expect(piece.start_s).toBeCloseTo(index === 0 ? 0 : (pieces[index - 1]?.end_s ?? 0), 9));
      expect(pieces.at(-1)?.end_s).toBe(MAX_TIME_S);
    });
  });
});
