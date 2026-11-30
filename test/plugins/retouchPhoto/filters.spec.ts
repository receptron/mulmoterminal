import { describe, it, expect } from "vitest";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS, type Adjustments } from "../../../plugins/retouchPhoto/adjustments";
import {
  curveAt,
  FILTER_NAMES,
  FILTER_PRESETS,
  filterCurves,
  filteredAdjustments,
  FULL_INTENSITY,
  isFilterShape,
  normalizeFilter,
} from "../../../plugins/retouchPhoto/filters";
import { buildChannelLuts } from "../../../plugins/retouchPhoto/pixels";

const SEED = 20261202;
const CASES = 400;

function lcg(seed: number): () => number {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (Math.imul(state.value, 1664525) + 1013904223) >>> 0;
    return state.value / 2 ** 32;
  };
}

const randomAdjustments = (next: () => number): Adjustments =>
  ADJUSTMENT_SPECS.reduce<Adjustments>((all, spec) => ({ ...all, [spec.name]: spec.min + (spec.max - spec.min) * next() }), { ...NEUTRAL_ADJUSTMENTS });

describe("the presets", () => {
  it("have distinct names", () => {
    expect(new Set(FILTER_NAMES).size).toBe(FILTER_NAMES.length);
  });

  it.each(FILTER_PRESETS.map((preset) => [preset.name, preset] as const))("%s only uses adjustments the card has, within their ranges", (_name, preset) => {
    Object.entries(preset.adjustments).forEach(([name, value]) => {
      const spec = ADJUSTMENT_SPECS.find((candidate) => candidate.name === name);
      expect(spec, name).toBeDefined();
      expect(value, name).toBeGreaterThanOrEqual(spec?.min ?? Number.NaN);
      expect(value, name).toBeLessThanOrEqual(spec?.max ?? Number.NaN);
    });
  });

  it.each(FILTER_PRESETS.flatMap((preset) => ("curves" in preset ? preset.curves.map((curve, channel) => [preset.name, channel, curve] as const) : [])))(
    "%s channel %s has a curve from 0 to 1 that never falls",
    (_name, _channel, curve) => {
      expect(curve[0]?.[0]).toBe(0);
      expect(curve.at(-1)?.[0]).toBe(1);
      curve.forEach(([input, output], index) => {
        expect(output).toBeGreaterThanOrEqual(0);
        expect(output).toBeLessThanOrEqual(1);
        if (index > 0) {
          expect(input).toBeGreaterThan(curve[index - 1]?.[0] ?? Number.NaN);
          expect(output).toBeGreaterThanOrEqual(curve[index - 1]?.[1] ?? Number.NaN);
        }
      });
    },
  );
});

/** Whether a lookup table ever gives a lower value for a higher level. */
const falls = (lut: Uint8ClampedArray): boolean => Array.from(lut).some((value, level) => level > 0 && value < (lut[level - 1] ?? 0));

describe(`every preset at a random intensity, over random adjustments (seed ${SEED})`, () => {
  it("never swaps two tones on any channel", () => {
    const next = lcg(SEED);
    const falling = Array.from({ length: CASES }, () => {
      const name = FILTER_NAMES[Math.floor(next() * FILTER_NAMES.length)] ?? "crisp";
      const filter = { name, intensity: next() * FULL_INTENSITY };
      const luts = buildChannelLuts(filteredAdjustments(randomAdjustments(next), filter), filterCurves(filter));
      return { filter, luts };
    }).filter(({ luts }) => luts.some(falls));
    expect(falling.map(({ filter }) => filter)).toEqual([]);
  });
});

describe("filteredAdjustments", () => {
  const mine = { ...NEUTRAL_ADJUSTMENTS, contrast: 20, temperature: 90 };

  it("leaves the user's values alone with no filter, or at no intensity", () => {
    expect(filteredAdjustments(mine, null)).toEqual(mine);
    expect(filteredAdjustments(mine, { name: "warm", intensity: 0 })).toEqual(mine);
  });

  it("adds the look's values scaled by intensity, held to each range", () => {
    expect(filteredAdjustments(mine, { name: "warm", intensity: 50 })).toEqual({ ...mine, temperature: 100, tint: 2.5, saturation: 4, brightness: 4 });
    expect(filteredAdjustments(NEUTRAL_ADJUSTMENTS, { name: "blackAndWhite", intensity: 100 })).toEqual({
      ...NEUTRAL_ADJUSTMENTS,
      saturation: -100,
      contrast: 10,
    });
  });
});

describe("filterCurves", () => {
  it("has nothing for no filter, no intensity, or a look without curves", () => {
    expect(filterCurves(null)).toBeNull();
    expect(filterCurves({ name: "film", intensity: 0 })).toBeNull();
    expect(filterCurves({ name: "crisp", intensity: 100 })).toBeNull();
  });

  it("gives a look's curves with the share its intensity mixes in", () => {
    expect(filterCurves({ name: "film", intensity: 40 })?.share).toBeCloseTo(0.4, 12);
  });
});

describe("a look's curves on the lookup tables", () => {
  it("lift film's blue shadows by the curve's start, mixed in by intensity, and leave red's black alone", () => {
    const blackAt = (intensity: number) => {
      const filter = { name: "film" as const, intensity };
      return buildChannelLuts(NEUTRAL_ADJUSTMENTS, filterCurves(filter)).map((lut) => lut[0]);
    };
    const FILM_BLUE_FLOOR = 0.06 * 255;
    expect(blackAt(0)).toEqual([0, 0, 0]);
    expect(blackAt(100)[2]).toBeCloseTo(FILM_BLUE_FLOOR, 0);
    expect(blackAt(50)[2]).toBeCloseTo(FILM_BLUE_FLOOR / 2, 0);
    expect(blackAt(100)[0]).toBe(0);
  });
});

describe("curveAt", () => {
  const curve = [
    [0, 0.1],
    [0.5, 0.4],
    [1, 1],
  ] as const;

  it.each([
    [0, 0.1],
    [0.25, 0.25],
    [0.5, 0.4],
    [0.75, 0.7],
    [1, 1],
    [-1, 0.1],
    [2, 1],
  ])("at %s is %s", (value, expected) => {
    expect(curveAt(curve, value)).toBeCloseTo(expected, 12);
  });
});

describe("normalizeFilter and isFilterShape", () => {
  it.each([
    ["nothing", undefined, null],
    ["a string", "warm", null],
    ["an unknown look", { name: "sepia" }, null],
    ["a look with no intensity, at full strength", { name: "warm" }, { name: "warm", intensity: 100 }],
    ["a look past full strength", { name: "film", intensity: 250 }, { name: "film", intensity: 100 }],
    ["a look below none", { name: "film", intensity: -5 }, { name: "film", intensity: 0 }],
    ["a NaN intensity, at full strength", { name: "film", intensity: Number.NaN }, { name: "film", intensity: 100 }],
  ])("turns %s into %j", (_label, raw, expected) => {
    expect(normalizeFilter(raw)).toEqual(expected);
  });

  it.each([
    ["a look at half strength", { name: "cool", intensity: 50 }, true],
    ["no intensity", { name: "cool" }, false],
    ["an unknown look", { name: "sepia", intensity: 50 }, false],
    ["past full strength", { name: "cool", intensity: 101 }, false],
    ["not an object", "cool", false],
  ])("judges %s", (_label, value, expected) => {
    expect(isFilterShape(value)).toBe(expected);
  });
});
