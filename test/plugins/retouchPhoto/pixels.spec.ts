import { describe, it, expect } from "vitest";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS, type Adjustments } from "../../../plugins/retouchPhoto/adjustments";
import { applyAdjustments, buildChannelLuts } from "../../../plugins/retouchPhoto/pixels";

const LEVELS = 256;
const RANDOM_CASES = 200;

/** Every level on every channel once, with a varying alpha that must come through untouched. */
function allLevels(): Uint8ClampedArray {
  return Uint8ClampedArray.from({ length: LEVELS * 4 }, (_unused, index) => (index % 4 === 3 ? (index * 7) % LEVELS : Math.floor(index / 4)));
}

/** A deterministic generator, so a failure names the case that produced it. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 2 ** 32;
    return state / 2 ** 32;
  };
}

function randomAdjustments(next: () => number): Adjustments {
  return ADJUSTMENT_SPECS.reduce<Adjustments>((all, spec) => ({ ...all, [spec.name]: spec.min + (spec.max - spec.min) * next() }), { ...NEUTRAL_ADJUSTMENTS });
}

const adjusted = (rgba: Uint8ClampedArray, adjustments: Adjustments): Uint8ClampedArray => {
  const copy = new Uint8ClampedArray(rgba);
  applyAdjustments(copy, adjustments);
  return copy;
};

const channel = (rgba: Uint8ClampedArray, offset: number): number[] => Array.from({ length: rgba.length / 4 }, (_unused, pixel) => rgba[pixel * 4 + offset]);

describe("applyAdjustments", () => {
  it("leaves every level unchanged when nothing is adjusted", () => {
    const pixels = allLevels();
    expect(adjusted(pixels, NEUTRAL_ADJUSTMENTS)).toEqual(pixels);
  });

  it("never touches alpha, whatever the adjustments", () => {
    const pixels = allLevels();
    const next = seededRandom(1);
    Array.from({ length: RANDOM_CASES }).forEach(() => {
      expect(channel(adjusted(pixels, randomAdjustments(next)), 3)).toEqual(channel(pixels, 3));
    });
  });

  it("brightens with positive exposure and darkens with negative", () => {
    const gray = Uint8ClampedArray.from([100, 100, 100, 255]);
    expect(adjusted(gray, { ...NEUTRAL_ADJUSTMENTS, exposure: 1 })[0]).toBeGreaterThan(100);
    expect(adjusted(gray, { ...NEUTRAL_ADJUSTMENTS, exposure: -1 })[0]).toBeLessThan(100);
  });

  it("flattens everything to mid gray at contrast -100", () => {
    const flattened = adjusted(allLevels(), { ...NEUTRAL_ADJUSTMENTS, contrast: -100 });
    [0, 1, 2].forEach((offset) => channel(flattened, offset).forEach((value) => expect(value).toBe(128)));
  });

  it("makes a pixel gray at saturation -100", () => {
    const [red, green, blue] = adjusted(Uint8ClampedArray.from([200, 80, 30, 255]), { ...NEUTRAL_ADJUSTMENTS, saturation: -100 });
    expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeLessThanOrEqual(1);
  });

  it("warms by raising red and lowering blue, and cools the other way", () => {
    const gray = Uint8ClampedArray.from([128, 128, 128, 255]);
    const [warmRed, , warmBlue] = adjusted(gray, { ...NEUTRAL_ADJUSTMENTS, temperature: 100 });
    const [coolRed, , coolBlue] = adjusted(gray, { ...NEUTRAL_ADJUSTMENTS, temperature: -100 });
    expect(warmRed).toBeGreaterThan(128);
    expect(warmBlue).toBeLessThan(128);
    expect(coolRed).toBeLessThan(128);
    expect(coolBlue).toBeGreaterThan(128);
  });

  it("lowers green with a positive tint", () => {
    expect(adjusted(Uint8ClampedArray.from([128, 128, 128, 255]), { ...NEUTRAL_ADJUSTMENTS, tint: 100 })[1]).toBeLessThan(128);
  });

  it("lifts dark tones with shadows and leaves white where it was", () => {
    const lifted = adjusted(Uint8ClampedArray.from([30, 30, 30, 255, 255, 255, 255, 255]), { ...NEUTRAL_ADJUSTMENTS, shadows: 100 });
    expect(lifted[0]).toBeGreaterThan(30);
    expect(lifted[4]).toBe(255);
  });

  it("pulls bright tones down with negative highlights and leaves black where it was", () => {
    const recovered = adjusted(Uint8ClampedArray.from([0, 0, 0, 255, 230, 230, 230, 255]), { ...NEUTRAL_ADJUSTMENTS, highlights: -100 });
    expect(recovered[0]).toBe(0);
    expect(recovered[4]).toBeLessThan(230);
  });

  it("handles an empty buffer", () => {
    expect(adjusted(new Uint8ClampedArray(0), { ...NEUTRAL_ADJUSTMENTS, exposure: 2 })).toEqual(new Uint8ClampedArray(0));
  });
});

/** The first level at which the table goes DOWN, or -1 when it never does. */
const firstDescent = (lut: Uint8ClampedArray): number => Array.from(lut).findIndex((value, level) => level > 0 && value < lut[level - 1]);

describe("buildChannelLuts", () => {
  it("keeps tone order on every channel for any adjustments short of a fully flat contrast", () => {
    const next = seededRandom(2);
    Array.from({ length: RANDOM_CASES }).forEach((_unused, index) => {
      const adjustments = { ...randomAdjustments(next), contrast: -99 + 199 * next() };
      const descents = buildChannelLuts(adjustments).map(firstDescent);
      expect(descents, `case ${index}, ${JSON.stringify(adjustments)}`).toEqual([-1, -1, -1]);
    });
  });
});

describe("the light adjustments, on the red channel's curve", () => {
  const DARK = 40;
  const MID = 128;
  const BRIGHT = 220;
  const curve = (adjustment: Partial<Adjustments>) => buildChannelLuts({ ...NEUTRAL_ADJUSTMENTS, ...adjustment })[0];
  const neutral = curve({});
  const DIRECTION_OF_SIGN: Record<number, "up" | "down" | "same"> = { 1: "up", [-1]: "down", 0: "same" };

  it.each<[string, Partial<Adjustments>, Record<string, "up" | "down" | "same">]>([
    ["brightness up lifts the midtones and keeps black and white", { brightness: 60 }, { 0: "same", [MID]: "up", 255: "same" }],
    ["brightness down lowers the midtones and keeps black and white", { brightness: -60 }, { 0: "same", [MID]: "down", 255: "same" }],
    ["black point up crushes the shadows and keeps white", { blackPoint: 60 }, { [DARK]: "down", 255: "same" }],
    ["black point down lifts black", { blackPoint: -60 }, { 0: "up" }],
    ["white point up brightens the highlights and keeps black", { whitePoint: 60 }, { 0: "same", [BRIGHT]: "up" }],
    ["white point down dims white", { whitePoint: -60 }, { 255: "down" }],
    ["brilliance up lifts the shadows and holds back the highlights", { brilliance: 80 }, { [DARK]: "up", [BRIGHT]: "down" }],
    ["brilliance down deepens the shadows and pushes the highlights", { brilliance: -80 }, { [DARK]: "down", [BRIGHT]: "up" }],
    ["fade lifts black and softens white", { fade: 80 }, { 0: "up", 255: "down" }],
  ])("%s", (_label, adjustment, expected) => {
    const moved = curve(adjustment);
    Object.entries(expected).forEach(([levelText, direction]) => {
      const input = Number(levelText);
      const delta = (moved[input] ?? 0) - (neutral[input] ?? 0);
      const actual = DIRECTION_OF_SIGN[Math.sign(delta)];
      expect(actual, `level ${input}`).toBe(direction);
    });
  });
});

describe("brightness, with every other adjustment random (seeded)", () => {
  const BRIGHTNESS_CASES = 300;
  const SEED_FOR_BRIGHTNESS = 77;

  /** Every channel level where raising brightness darkened the tone or lowering it lightened it. */
  function wrongWayFor(others: Adjustments) {
    const at = (value: number) => buildChannelLuts({ ...others, brightness: value });
    const [base, raised, lowered] = [at(0), at(60), at(-60)];
    return base.flatMap((channel, channelIndex) =>
      Array.from(channel).flatMap((before, level) => {
        const up = raised[channelIndex]?.[level] ?? 0;
        const down = lowered[channelIndex]?.[level] ?? 0;
        return up < before || down > before ? [{ others, channelIndex, level, before, up, down }] : [];
      }),
    );
  }

  it("never darkens a tone when raised, nor lightens one when lowered, on any channel", () => {
    const next = seededRandom(SEED_FOR_BRIGHTNESS);
    expect(Array.from({ length: BRIGHTNESS_CASES }, () => randomAdjustments(next)).flatMap(wrongWayFor)).toEqual([]);
  });

  it("keeps white white when exposure has pushed it past the top and contrast is lowered", () => {
    const [red] = buildChannelLuts({ ...NEUTRAL_ADJUSTMENTS, exposure: 3, contrast: -50, brightness: 1 });
    expect(red[255]).toBe(255);
  });
});
