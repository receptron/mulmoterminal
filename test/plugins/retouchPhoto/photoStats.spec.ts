import { describe, it, expect } from "vitest";
import { photoStats } from "../../../plugins/retouchPhoto/photoStats";

const PIXELS = 1000;

/** A frame of `count` pixels, each `rgb(index)`. */
function frame(rgb: (index: number) => [number, number, number], count = PIXELS): Uint8ClampedArray {
  const data = new Uint8ClampedArray(count * 4);
  Array.from({ length: count }, (_unused, index) => data.set([...rgb(index), 255], index * 4));
  return data;
}

describe("photoStats", () => {
  it("measures a dark, crushed frame", () => {
    const stats = photoStats(frame((index) => (index < 400 ? [0, 0, 0] : [40, 40, 40])));
    expect(stats.meanLuma).toBeCloseTo(24, 0);
    expect(stats.crushedPercent).toBe(40);
    expect(stats.blownPercent).toBe(0);
  });

  it("measures a bright, blown frame", () => {
    const stats = photoStats(frame((index) => (index < 250 ? [255, 255, 255] : [200, 200, 200])));
    expect(stats.blownPercent).toBe(25);
    expect(stats.highLuma).toBe(255);
  });

  it("finds the 1st and 99th percentiles of a full ramp", () => {
    const stats = photoStats(frame((index) => [index, index, index], 256));
    expect(stats.lowLuma).toBe(2);
    expect(stats.highLuma).toBe(253);
  });

  it("puts the 1st percentile on the level holding the 1st pixel of a hundred, not the one after", () => {
    const stats = photoStats(frame((index) => [index, index, index], 100));
    expect(stats.lowLuma).toBe(0);
    expect(stats.highLuma).toBe(98);
  });

  it.each<[string, [number, number, number], { warmth: number; greenCast: number }]>([
    ["warm", [200, 150, 100], { warmth: 100, greenCast: 0 }],
    ["cool", [100, 150, 200], { warmth: -100, greenCast: 0 }],
    ["green", [100, 180, 100], { warmth: 0, greenCast: 80 }],
    ["magenta", [180, 100, 180], { warmth: 0, greenCast: -80 }],
  ])("reads a %s cast", (_label, rgb, expected) => {
    expect(photoStats(frame(() => rgb))).toMatchObject(expected);
  });

  it("measures only visible pixels: transparent padding is not a shadow", () => {
    const data = new Uint8ClampedArray(PIXELS * 4);
    Array.from({ length: PIXELS }, (_unused, index) => data.set(index < 250 ? [128, 128, 128, 255] : [0, 0, 0, 0], index * 4));
    const stats = photoStats(data);
    expect(stats.meanLuma).toBeCloseTo(128, 0);
    expect(stats.crushedPercent).toBe(0);
    expect(stats.lowLuma).toBe(128);
  });

  it("gives defined numbers for a frame with nothing visible", () => {
    const stats = photoStats(new Uint8ClampedArray(PIXELS * 4));
    expect(Object.values(stats).every(Number.isFinite)).toBe(true);
    expect(stats.crushedPercent).toBe(0);
  });

  it("calls a grey frame unsaturated and a pure colour fully saturated", () => {
    expect(photoStats(frame(() => [128, 128, 128])).saturationPercent).toBe(0);
    expect(photoStats(frame(() => [255, 0, 0])).saturationPercent).toBe(100);
  });
});
