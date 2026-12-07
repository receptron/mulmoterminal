import { describe, expect, it } from "vitest";
import { MAX_TIME_S } from "../../../plugins/editVideo/edit";
import { PEAKS_PER_SECOND, clipColumns, isWaveform, scaledPeaks, waveformShape } from "../../../plugins/editVideo/waveform";
import { seededRandom } from "../../helpers/seededRandom";

const clip = (start: number, end: number) => ({ start, end, speed: 1 });
const loudestOf = (values: readonly number[]) => values.reduce((most, value) => Math.max(most, value), 0);

describe("isWaveform", () => {
  it("takes whole-number peaks from silence to full scale at the server's rate", () => {
    expect(isWaveform({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [0, 50, 100] })).toBe(true);
    expect(isWaveform({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [] })).toBe(true);
  });

  it.each([
    ["no object", null],
    ["another rate", { peaksPerSecond: 10, peaks: [1] }],
    ["peaks not a list", { peaksPerSecond: PEAKS_PER_SECOND, peaks: "1,2" }],
    ["a fraction", { peaksPerSecond: PEAKS_PER_SECOND, peaks: [0.5] }],
    ["past full scale", { peaksPerSecond: PEAKS_PER_SECOND, peaks: [101] }],
    ["below silence", { peaksPerSecond: PEAKS_PER_SECOND, peaks: [-1] }],
    ["not a number", { peaksPerSecond: PEAKS_PER_SECOND, peaks: ["5"] }],
    ["longer than any video", { peaksPerSecond: PEAKS_PER_SECOND, peaks: new Array(MAX_TIME_S * PEAKS_PER_SECOND + 1).fill(0) }],
  ])("refuses %s", (_name, value) => {
    expect(isWaveform(value)).toBe(false);
  });
});

describe("scaledPeaks", () => {
  it("makes the loudest peak of the video full height", () => {
    expect(scaledPeaks({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [0, 10, 20] })).toEqual([0, 0.5, 1]);
  });

  it("leaves a silent video flat rather than dividing by nothing", () => {
    expect(scaledPeaks({ peaksPerSecond: PEAKS_PER_SECOND, peaks: [0, 0] })).toEqual([0, 0]);
  });
});

describe("clipColumns", () => {
  const peaks = Array.from({ length: 100 }, (_, index) => index / 100);

  it("takes the peaks of the source the clip plays", () => {
    expect(clipColumns(peaks, 10, clip(1, 2))).toEqual(peaks.slice(10, 20));
  });

  it("widens to whole peaks at each end", () => {
    expect(clipColumns(peaks, 10, clip(1.05, 1.95))).toEqual(peaks.slice(10, 20));
  });

  it("stops where the audio ends, and has nothing past it", () => {
    expect(clipColumns(peaks, 10, clip(9, 20))).toEqual(peaks.slice(90));
    expect(clipColumns(peaks, 10, clip(50, 60))).toEqual([]);
  });

  it("pools a long clip by the maximum, so a short loud peak survives", () => {
    const quietWithOneBang = new Array(1000).fill(0.1);
    quietWithOneBang[537] = 1;
    const columns = clipColumns(quietWithOneBang, 10, clip(0, 100), 10);
    expect(columns).toHaveLength(10);
    expect(columns[5]).toBe(1);
    expect(columns.filter((level) => level === 1)).toHaveLength(1);
  });

  it("keeps every peak in exactly one column, the loudest of each slice on top (generated)", () => {
    const random = seededRandom(3892);
    Array.from({ length: 200 }).forEach(() => {
      const levels = Array.from({ length: 1 + random.below(3000) }, () => random.fraction());
      const maxColumns = 1 + random.below(500);
      const start = random.fraction() * (levels.length / 10);
      const end = start + random.fraction() * (levels.length / 10);
      const span = levels.slice(Math.floor(start * 10), Math.min(levels.length, Math.ceil(end * 10)));
      const columns = clipColumns(levels, 10, clip(start, end), maxColumns);
      expect(columns).toHaveLength(Math.min(span.length, maxColumns));
      expect(loudestOf(columns)).toBe(loudestOf(span));
      columns.forEach((level) => expect(span).toContain(level));
    });
  });
});

describe("waveformShape", () => {
  it("draws one bar per audible column, centred, in a box a column wide and one high", () => {
    const shape = waveformShape([1, 0, 0.5]);
    expect(shape?.viewBox).toBe("0 0 3 1");
    expect(shape?.d).toBe("M0 0h1V1h-1ZM2 0.25h1V0.75h-1Z");
  });

  it("is nothing when there is nothing to hear", () => {
    expect(waveformShape([])).toBeNull();
    expect(waveformShape([0, 0])).toBeNull();
  });
});
