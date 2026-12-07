import { describe, expect, it } from "vitest";
import type { Clip } from "../../../plugins/editVideo/edit";
import { followsSource, renderableSegments, type Segment } from "../../../plugins/editVideo/renderable";

const clip = (start: number, end: number, speed = 1): Clip => ({ start, end, speed });
const segment = (start_s: number, end_s: number, speed = 1): Segment => ({ start_s, end_s, speed });

describe("renderableSegments", () => {
  it("renders the clips in play order at their speeds", () => {
    expect(renderableSegments([clip(5, 7, 2), clip(1, 2), clip(5, 7, 0.5)])).toEqual({
      ok: true,
      segments: [segment(5, 7, 2), segment(1, 2), segment(5, 7, 0.5)],
    });
  });

  it("joins a clip that goes on where the one before ended at its speed, as one stretch of the source", () => {
    expect(renderableSegments([clip(0, 1.5), clip(1.5, 3), clip(3, 4)])).toEqual({ ok: true, segments: [segment(0, 4)] });
    expect(renderableSegments([clip(0, 1, 2), clip(1, 2, 2)])).toEqual({ ok: true, segments: [segment(0, 2, 2)] });
  });

  it("keeps clips apart across a gap, a speed change or a jump back", () => {
    expect(renderableSegments([clip(0, 1), clip(2, 3)])).toEqual({ ok: true, segments: [segment(0, 1), segment(2, 3)] });
    expect(renderableSegments([clip(0, 1), clip(1, 2, 2)])).toEqual({ ok: true, segments: [segment(0, 1), segment(1, 2, 2)] });
    expect(renderableSegments([clip(0, 2), clip(1, 3)])).toEqual({ ok: true, segments: [segment(0, 2), segment(1, 3)] });
    expect(renderableSegments([clip(0, 1), clip(0, 1)])).toEqual({ ok: true, segments: [segment(0, 1), segment(0, 1)] });
  });

  it("does not join across a clip it did not join", () => {
    expect(renderableSegments([clip(0, 1), clip(5, 6), clip(1, 2)])).toEqual({ ok: true, segments: [segment(0, 1), segment(5, 6), segment(1, 2)] });
  });

  it("does not change the clips it was given", () => {
    const clips = [clip(0, 1), clip(1, 2)];
    renderableSegments(clips);
    expect(clips).toEqual([clip(0, 1), clip(1, 2)]);
  });

  it("refuses an edit with no clips", () => {
    expect(renderableSegments([])).toEqual({ ok: false, reason: "empty" });
  });
});

describe("followsSource", () => {
  it.each([[[segment(0, 1)]], [[segment(0, 1), segment(1, 2)]], [[segment(1, 2), segment(5, 7)]], [[]]])("keeps the source's clock for %j", (segments) => {
    expect(followsSource(segments)).toBe(true);
  });

  it.each([
    ["a faster part", [segment(0, 1), segment(2, 3, 2)]],
    ["a slower part", [segment(0, 1, 0.5)]],
    ["a part moved earlier", [segment(5, 7), segment(1, 2)]],
    ["a part played twice", [segment(0, 1), segment(0, 1)]],
    ["parts that overlap", [segment(0, 2), segment(1, 3)]],
  ])("does not with %s", (_name, segments) => {
    expect(followsSource(segments)).toBe(false);
  });
});
