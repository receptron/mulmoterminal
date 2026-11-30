import { describe, it, expect } from "vitest";
import { NEUTRAL_ADJUSTMENTS, type Adjustments } from "../../../plugins/retouchPhoto/adjustments";
import { hasSplitToning, hueTint, inGamutShare, luma, splitToningTable, vibranceFactor } from "../../../plugins/retouchPhoto/colour";
import { applyAdjustments } from "../../../plugins/retouchPhoto/pixels";

const CLOSE = 9;
const LEVELS = 256;

const with_ = (adjustment: Partial<Adjustments>): Adjustments => ({ ...NEUTRAL_ADJUSTMENTS, ...adjustment });

/** One pixel through applyAdjustments. */
function adjusted(rgb: [number, number, number], adjustment: Partial<Adjustments>): [number, number, number] {
  const pixel = new Uint8ClampedArray([...rgb, 255]);
  applyAdjustments(pixel, with_(adjustment));
  return [pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0];
}

const spread = ([red, green, blue]: [number, number, number]): number => Math.max(red, green, blue) - Math.min(red, green, blue);

describe("vibranceFactor", () => {
  it("is 1 at zero, above 1 when raised and below when lowered", () => {
    expect(vibranceFactor(120, 100, 90, 0)).toBe(1);
    expect(vibranceFactor(100, 120, 140, 50)).toBeGreaterThan(1);
    expect(vibranceFactor(100, 120, 140, -50)).toBeLessThan(1);
  });

  it("lifts a muted colour more than a vivid one, and a blue more than a skin tone as muted", () => {
    expect(vibranceFactor(110, 120, 140, 100)).toBeGreaterThan(vibranceFactor(20, 80, 240, 100));
    expect(vibranceFactor(110, 120, 140, 100)).toBeGreaterThan(vibranceFactor(140, 120, 110, 100));
  });
});

describe("hueTint", () => {
  it.each([
    [0, 0],
    [120, 1],
    [240, 2],
    [360, 0],
    [-120, 2],
  ])("at %s degrees leans most to channel %s and adds no brightness", (hue, channel) => {
    const tint = hueTint(hue);
    expect(tint.indexOf(Math.max(...tint))).toBe(channel);
    expect(luma(...tint)).toBeCloseTo(0, CLOSE);
  });
});

describe("splitToningTable", () => {
  const table = (adjustment: Partial<Adjustments>) => splitToningTable(with_(adjustment));
  const at = (values: Float32Array, level: number): [number, number, number] => [
    values[level * 3] ?? 0,
    values[level * 3 + 1] ?? 0,
    values[level * 3 + 2] ?? 0,
  ];

  it("adds nothing with both amounts at zero, whatever the hues", () => {
    expect(hasSplitToning(with_({ shadowTintHue: 200, highlightTintHue: 40 }))).toBe(false);
    expect(Array.from(table({ shadowTintHue: 200, highlightTintHue: 40 })).every((shift) => shift === 0)).toBe(true);
  });

  it("tints black with the shadow hue and white with the highlight hue, and leaves the middle alone at balance 0", () => {
    const toned = table({ shadowTintHue: 240, shadowTintAmount: 100, highlightTintHue: 30, highlightTintAmount: 100 });
    const [shadowRed, , shadowBlue] = at(toned, 0);
    const [highlightRed, , highlightBlue] = at(toned, LEVELS - 1);
    expect(shadowBlue).toBeGreaterThan(shadowRed);
    expect(highlightRed).toBeGreaterThan(highlightBlue);
    expect(at(toned, 127).every((shift) => Math.abs(shift) < 1)).toBe(true);
  });

  it("never brightens or darkens: every level's shift has no luma", () => {
    const toned = table({ shadowTintHue: 300, shadowTintAmount: 70, highlightTintHue: 90, highlightTintAmount: 40, splitToningBalance: 30 });
    expect(Array.from({ length: LEVELS }, (_unused, level) => Math.abs(luma(...at(toned, level)))).every((shift) => shift < 1e-4)).toBe(true);
  });

  it("gives the highlights more of the range at a positive balance", () => {
    const shifted = (balance: number) => Math.abs(at(table({ highlightTintHue: 30, highlightTintAmount: 100, splitToningBalance: balance }), 100)[0]);
    expect(shifted(80)).toBeGreaterThan(shifted(0));
    expect(shifted(-80)).toBe(0);
  });
});

describe("inGamutShare", () => {
  it.each<[string, [number, number, number], [number, number, number], number]>([
    ["room for all of it", [100, 100, 100], [20, -10, 5], 1],
    ["black, which no tint can darken", [0, 0, 0], [-5, 2, 30], 0],
    ["white, which no tint can lighten", [255, 255, 255], [10, -3, -40], 0],
    ["a channel that would pass the top", [250, 100, 100], [10, -5, -5], 0.5],
    ["no shift", [255, 0, 255], [0, 0, 0], 1],
  ])("takes %s", (_label, base, shift, expected) => {
    expect(inGamutShare(base, shift)).toBeCloseTo(expected, CLOSE);
  });
});

describe("in the pixel transform", () => {
  it("vibrance spreads a muted colour more than a vivid one", () => {
    const muted: [number, number, number] = [110, 120, 140];
    const vivid: [number, number, number] = [20, 80, 240];
    const gain = (rgb: [number, number, number]) => spread(adjusted(rgb, { vibrance: 100 })) / spread(adjusted(rgb, {}));
    expect(gain(muted)).toBeGreaterThan(gain(vivid));
    expect(adjusted([128, 128, 128], { vibrance: 100 })).toEqual([128, 128, 128]);
  });

  it.each([0, 3, 128, 252, 255])("split toning keeps the brightness of a %s grey, at the ends of the range too", (level) => {
    const toning = { shadowTintHue: 240, shadowTintAmount: 100, highlightTintHue: 30, highlightTintAmount: 100 };
    const toned = adjusted([level, level, level], toning);
    expect(toned.every((channel) => channel >= 0 && channel <= 255)).toBe(true);
    expect(Math.abs(luma(...toned) - level)).toBeLessThan(1);
  });

  it("split toning tints a dark grey and a light grey towards their hues, keeping their brightness", () => {
    const toning = { shadowTintHue: 240, shadowTintAmount: 100, highlightTintHue: 30, highlightTintAmount: 100 };
    const dark = adjusted([30, 30, 30], toning);
    const light = adjusted([225, 225, 225], toning);
    expect(dark[2]).toBeGreaterThan(dark[0]);
    expect(light[0]).toBeGreaterThan(light[2]);
    expect(Math.abs(luma(...dark) - 30)).toBeLessThan(1.5);
    expect(Math.abs(luma(...light) - 225)).toBeLessThan(1.5);
  });
});
