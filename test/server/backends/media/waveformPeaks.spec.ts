// @vitest-environment node
import { describe, expect, it } from "vitest";
import { PEAKS_PER_SECOND } from "../../../../plugins/editVideo/waveform";
import { WAVEFORM_CACHE_VERSION, cacheOf, createPeakAccumulator, freshWaveform } from "../../../../server/backends/media/waveformPeaks";
import { seededRandom } from "../../../helpers/seededRandom";

const samples = (values: readonly number[]): Buffer => {
  const bytes = Buffer.alloc(values.length * 2);
  values.forEach((value, index) => bytes.writeInt16LE(value, index * 2));
  return bytes;
};

const peaksOf = (chunks: readonly Uint8Array[], samplesPerPeak: number): number[] => {
  const accumulator = createPeakAccumulator(samplesPerPeak);
  chunks.forEach((chunk) => accumulator.push(chunk));
  return accumulator.finish();
};

describe("createPeakAccumulator", () => {
  it("keeps the loudest sample of each slice, either sign, as a share of full scale", () => {
    expect(peaksOf([samples([0, 16384, -100, 0, -32768, 5])], 3)).toEqual([50, 100]);
  });

  it("closes a last slice that is shorter than the rest", () => {
    expect(peaksOf([samples([0, 0, 3277])], 2)).toEqual([0, 10]);
  });

  it("has no peaks for no audio", () => {
    expect(peaksOf([], 2)).toEqual([]);
    expect(peaksOf([Buffer.alloc(0)], 2)).toEqual([]);
  });

  it("drops a half sample left at the very end", () => {
    expect(peaksOf([Buffer.concat([samples([32767]), Buffer.from([0x7f])])], 1)).toEqual([100]);
  });

  it("gives the same peaks however the stream is cut, a sample split between chunks included (generated)", () => {
    const random = seededRandom(3892);
    Array.from({ length: 100 }).forEach(() => {
      const values = Array.from({ length: random.below(2000) }, () => random.below(65536) - 32768);
      const whole = samples(values);
      const chunks: Buffer[] = [];
      const cut = { at: 0 };
      while (cut.at < whole.length) {
        const next = Math.min(whole.length, cut.at + 1 + random.below(301));
        chunks.push(whole.subarray(cut.at, next));
        cut.at = next;
      }
      const samplesPerPeak = 1 + random.below(400);
      expect(peaksOf(chunks, samplesPerPeak)).toEqual(peaksOf([whole], samplesPerPeak));
      expect(peaksOf(chunks, samplesPerPeak)).toHaveLength(Math.ceil(values.length / samplesPerPeak));
    });
  });
});

describe("freshWaveform", () => {
  const source = { name: "talk.mp4", size: 1000, mtimeMs: 1234.5 };
  const waveform = { peaksPerSecond: PEAKS_PER_SECOND, peaks: [1, 2, 3] };

  it("gives back the waveform cached from the video as it is", () => {
    expect(freshWaveform(cacheOf(waveform, source), source)).toEqual(waveform);
  });

  it("refuses a cache that came from the video before it changed", () => {
    expect(freshWaveform(cacheOf(waveform, source), { ...source, size: 1001 })).toBeNull();
    expect(freshWaveform(cacheOf(waveform, source), { ...source, mtimeMs: 1235 })).toBeNull();
  });

  it("refuses the cache of another video whose cache shares the file (talk.mp4, talk.mov)", () => {
    expect(freshWaveform(cacheOf(waveform, source), { ...source, name: "talk.mov" })).toBeNull();
  });

  it.each([
    ["nothing", null],
    ["another version", { ...cacheOf(waveform, source), version: WAVEFORM_CACHE_VERSION + 1 }],
    ["no source", { ...cacheOf(waveform, source), source: undefined }],
    ["peaks that are not peaks", { ...cacheOf(waveform, source), peaks: ["a"] }],
  ])("refuses %s", (_name, cache) => {
    expect(freshWaveform(cache, source)).toBeNull();
  });
});
