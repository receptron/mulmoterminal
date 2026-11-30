import { describe, it, expect } from "vitest";
import { NEUTRAL_ADJUSTMENTS, type Adjustments } from "../../../plugins/retouchPhoto/adjustments";
import { applyTiltShift, hasTiltShift, tiltShiftBand, tiltShiftGuideStyle, tiltShiftWeight } from "../../../plugins/retouchPhoto/tiltShift";

const WIDTH = 60;
const HEIGHT = 80;
const ALPHA = 200;
const SEED = 20261204;
const CLOSE = 9;

function lcg(seed: number): () => number {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (Math.imul(state.value, 1664525) + 1013904223) >>> 0;
    return state.value / 2 ** 32;
  };
}

const band = (adjustment: Partial<Adjustments>) => tiltShiftBand({ ...NEUTRAL_ADJUSTMENTS, ...adjustment });

/** Vertical stripes, so a blur shows as a smaller difference between neighbouring columns. */
function stripes(): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  Array.from({ length: WIDTH * HEIGHT }, (_unused, index) => {
    const value = (index % WIDTH) % 2 === 0 ? 40 : 220;
    pixels.set([value, value, value, ALPHA], index * 4);
  });
  return pixels;
}

const rowContrast = (pixels: Uint8ClampedArray, y: number): number => Math.abs((pixels[(y * WIDTH + 30) * 4] ?? 0) - (pixels[(y * WIDTH + 31) * 4] ?? 0));

describe("tiltShiftBand and tiltShiftWeight", () => {
  it("is sharp across the middle and blurred far above and below, at the defaults", () => {
    const middle = band({});
    expect(tiltShiftWeight(WIDTH / 2, HEIGHT / 2, WIDTH, HEIGHT, middle)).toBe(0);
    expect(tiltShiftWeight(WIDTH / 2, 0, WIDTH, HEIGHT, middle)).toBe(1);
    expect(tiltShiftWeight(WIDTH / 2, HEIGHT, WIDTH, HEIGHT, middle)).toBe(1);
    expect(tiltShiftWeight(0, HEIGHT / 2, WIDTH, HEIGHT, middle)).toBe(0);
  });

  it("moves up with a negative position and down with a positive one", () => {
    expect(band({ tiltShiftPosition: -100 }).centreY).toBe(0);
    expect(band({ tiltShiftPosition: 100 }).centreY).toBe(1);
    expect(tiltShiftWeight(WIDTH / 2, 0, WIDTH, HEIGHT, band({ tiltShiftPosition: -100 }))).toBe(0);
  });

  it("halves and doubles its height at width -100 and +100", () => {
    expect(band({ tiltShiftWidth: -100 }).halfHeight * 2).toBeCloseTo(band({}).halfHeight, CLOSE);
    expect(band({ tiltShiftWidth: 100 }).halfHeight).toBeCloseTo(band({}).halfHeight * 2, CLOSE);
  });

  it("turns clockwise: at 45 degrees a point down and to the right of the centre stays sharp", () => {
    const turned = band({ tiltShiftAngle: 45 });
    const reach = HEIGHT / 3;
    expect(tiltShiftWeight(WIDTH / 2 + reach, HEIGHT / 2 + reach, WIDTH, HEIGHT, turned)).toBeCloseTo(0, CLOSE);
    expect(tiltShiftWeight(WIDTH / 2 + reach, HEIGHT / 2 - reach, WIDTH, HEIGHT, turned)).toBeGreaterThan(0);
  });
});

describe(`the guide matches the band the blur uses (seed ${SEED})`, () => {
  it("has its edges where the blur starts, at any position, width and angle", () => {
    const next = lcg(SEED);
    Array.from({ length: 200 }, () =>
      band({ tiltShiftPosition: next() * 200 - 100, tiltShiftWidth: next() * 200 - 100, tiltShiftAngle: next() * 180 - 90 }),
    ).forEach((guided) => {
      const style = tiltShiftGuideStyle(guided, WIDTH / HEIGHT);
      expect(style.top).toBe(`${guided.centreY * 100}%`);
      expect(style.height).toBe(`${2 * guided.halfHeight * 100}%`);
      expect(style.transform).toBe(`translate(-50%, -50%) rotate(${guided.angleDegrees}deg)`);
      const radians = (guided.angleDegrees * Math.PI) / 180;
      const toEdge = guided.halfHeight * HEIGHT;
      const edgeX = guided.centreX * WIDTH - Math.sin(radians) * toEdge;
      const edgeY = guided.centreY * HEIGHT + Math.cos(radians) * toEdge;
      expect(tiltShiftWeight(edgeX, edgeY, WIDTH, HEIGHT, guided)).toBeCloseTo(0, 6);
    });
  });
});

describe(`the guide reaches past the frame (seed ${SEED})`, () => {
  it("has both ends outside the frame at any aspect, position and angle", () => {
    const next = lcg(SEED + 1);
    const short = Array.from({ length: 500 }, () => {
      const aspect = Math.exp((next() * 2 - 1) * Math.log(20));
      const guided = band({ tiltShiftPosition: next() * 200 - 100, tiltShiftAngle: next() * 180 - 90 });
      const frameWidth = aspect;
      const frameHeight = 1;
      const halfLength = (frameWidth * Number.parseFloat(tiltShiftGuideStyle(guided, aspect).width)) / 100 / 2;
      const radians = (guided.angleDegrees * Math.PI) / 180;
      const centreX = guided.centreX * frameWidth;
      const centreY = guided.centreY * frameHeight;
      const ends = [1, -1].map((sign) => [centreX + sign * Math.cos(radians) * halfLength, centreY + sign * Math.sin(radians) * halfLength] as const);
      const inside = ([x, y]: readonly [number, number]) => x > 0 && x < frameWidth && y > 0 && y < frameHeight;
      return ends.some(inside) ? [{ aspect, guided }] : [];
    }).flat();
    expect(short).toEqual([]);
  });
});

describe("applyTiltShift", () => {
  const shifted = (adjustment: Partial<Adjustments>) => {
    const pixels = stripes();
    applyTiltShift(pixels, WIDTH, HEIGHT, { ...NEUTRAL_ADJUSTMENTS, ...adjustment });
    return pixels;
  };

  it("does nothing at zero strength", () => {
    expect(hasTiltShift(NEUTRAL_ADJUSTMENTS)).toBe(false);
    expect(shifted({ tiltShiftPosition: 50, tiltShiftAngle: 30 })).toEqual(stripes());
  });

  it("keeps the band sharp and blurs the rest, more at a higher strength", () => {
    const soft = shifted({ tiltShift: 40 });
    const strong = shifted({ tiltShift: 100 });
    expect(rowContrast(strong, HEIGHT / 2)).toBe(rowContrast(stripes(), HEIGHT / 2));
    expect(rowContrast(strong, 1)).toBeLessThan(rowContrast(stripes(), 1) / 2);
    expect(rowContrast(strong, 1)).toBeLessThanOrEqual(rowContrast(soft, 1));
  });

  it("blurs further at a higher strength, on a reference-size frame", () => {
    const REFERENCE_WIDTH = 1600;
    const ROWS = 40;
    const STRIPE_PX = 32;
    const wide = () => {
      const pixels = new Uint8ClampedArray(REFERENCE_WIDTH * ROWS * 4);
      Array.from({ length: REFERENCE_WIDTH * ROWS }, (_unused, index) => {
        const value = Math.floor((index % REFERENCE_WIDTH) / STRIPE_PX) % 2 === 0 ? 40 : 220;
        pixels.set([value, value, value, ALPHA], index * 4);
      });
      return pixels;
    };
    // The spread of the top row (far outside the band) once blurred at `strength`.
    const topRowSpread = (strength: number) => {
      const pixels = wide();
      applyTiltShift(pixels, REFERENCE_WIDTH, ROWS, { ...NEUTRAL_ADJUSTMENTS, tiltShift: strength });
      const row = Array.from({ length: REFERENCE_WIDTH }, (_unused, x) => pixels[x * 4] ?? 0);
      return Math.max(...row) - Math.min(...row);
    };
    expect(topRowSpread(100)).toBeLessThan(topRowSpread(20));
  });

  it("leaves alpha alone", () => {
    const result = shifted({ tiltShift: 100 });
    expect(Array.from({ length: WIDTH * HEIGHT }, (_unused, index) => result[index * 4 + 3]).every((alpha) => alpha === ALPHA)).toBe(true);
  });
});
