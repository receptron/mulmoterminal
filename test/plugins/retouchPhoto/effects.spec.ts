import { describe, it, expect } from "vitest";
import { NEUTRAL_ADJUSTMENTS, type Adjustments } from "../../../plugins/retouchPhoto/adjustments";
import { applyEffects, grainCell, grainNoise, hasEffects, vignetted, vignetteDistance, vignetteWeight } from "../../../plugins/retouchPhoto/effects";

const WIDTH = 60;
const HEIGHT = 40;
const GREY = 128;
const CLOSE = 9;

function frame(alpha = 200): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(GREY);
  Array.from({ length: WIDTH * HEIGHT }, (_unused, index) => (pixels[index * 4 + 3] = alpha));
  return pixels;
}

const at = (pixels: Uint8ClampedArray, x: number, y: number, channel = 0): number => pixels[(y * WIDTH + x) * 4 + channel] ?? Number.NaN;

const effected = (adjustment: Partial<Adjustments>): Uint8ClampedArray => {
  const pixels = frame();
  applyEffects(pixels, WIDTH, HEIGHT, { ...NEUTRAL_ADJUSTMENTS, ...adjustment });
  return pixels;
};

describe("vignetteDistance", () => {
  it("is 0 at the centre and 1 at the middle of each edge, for the default shape", () => {
    expect(vignetteDistance(WIDTH / 2, HEIGHT / 2, WIDTH, HEIGHT, 0)).toBeCloseTo(0, CLOSE);
    expect(vignetteDistance(WIDTH, HEIGHT / 2, WIDTH, HEIGHT, 0)).toBeCloseTo(1, CLOSE);
    expect(vignetteDistance(WIDTH / 2, 0, WIDTH, HEIGHT, 0)).toBeCloseTo(1, CLOSE);
  });

  it("is a circle at full roundness, measured on the short side", () => {
    const shortHalf = HEIGHT / 2;
    expect(vignetteDistance(WIDTH / 2 + shortHalf, HEIGHT / 2, WIDTH, HEIGHT, 100)).toBeCloseTo(1, CLOSE);
    expect(vignetteDistance(WIDTH / 2, HEIGHT / 2 + shortHalf, WIDTH, HEIGHT, 100)).toBeCloseTo(1, CLOSE);
  });

  it("puts the corner closer as the shape turns square", () => {
    const corner = (roundness: number) => vignetteDistance(WIDTH, HEIGHT, WIDTH, HEIGHT, roundness);
    expect(corner(0)).toBeCloseTo(Math.SQRT2, CLOSE);
    expect(corner(-100)).toBeLessThan(corner(-50));
    expect(corner(-50)).toBeLessThan(corner(0));
  });
});

describe("vignetteWeight", () => {
  it("never falls as the distance grows, and runs from none to full", () => {
    const weights = Array.from({ length: 200 }, (_unused, step) => vignetteWeight(step / 100, 0));
    expect(weights[0]).toBe(0);
    expect(weights.at(-1)).toBe(1);
    expect(weights.every((weight, index) => index === 0 || weight >= (weights[index - 1] ?? 0))).toBe(true);
  });

  it("starts nearer the centre at a lower midpoint", () => {
    expect(vignetteWeight(0.9, -100)).toBeGreaterThan(vignetteWeight(0.9, 0));
    expect(vignetteWeight(0.9, 0)).toBeGreaterThan(vignetteWeight(0.9, 100));
  });
});

describe("vignetted", () => {
  it("darkens with a negative amount and lightens with a positive one, by its weight", () => {
    expect(vignetted(200, -100, 1)).toBeLessThan(vignetted(200, -50, 1));
    expect(vignetted(200, -50, 1)).toBeLessThan(200);
    expect(vignetted(100, 100, 1)).toBeGreaterThan(100);
    expect(vignetted(100, 100, 1)).toBeLessThanOrEqual(255);
    expect(vignetted(100, -100, 0)).toBe(100);
  });
});

describe("grain", () => {
  it("is the same for the same cell, within -1..1, and centred on zero", () => {
    expect(grainNoise(3, 7)).toBe(grainNoise(3, 7));
    const samples = Array.from({ length: 10000 }, (_unused, index) => grainNoise(index % 100, Math.floor(index / 100)));
    expect(samples.every((value) => value >= -1 && value <= 1)).toBe(true);
    expect(Math.abs(samples.reduce((sum, value) => sum + value, 0) / samples.length)).toBeLessThan(0.05);
    expect(new Set(samples.map((value) => value.toFixed(3))).size).toBeGreaterThan(1000);
  });

  it.each([
    [8192, 1600],
    [6000, 1600],
    [4032, 1600],
    [1600, 1600],
  ])("puts every pixel of a %spx-long save that lies under one pixel of the %spx preview in that pixel's cell", (fullEdge, previewEdge) => {
    const mismatched = Array.from({ length: previewEdge }, (_unused, previewX) => previewX).flatMap((previewX) => {
      const first = Math.ceil((previewX * fullEdge) / previewEdge);
      const last = Math.ceil(((previewX + 1) * fullEdge) / previewEdge) - 1;
      const cells = new Set(Array.from({ length: last - first + 1 }, (_unused, step) => grainCell(first + step, fullEdge)));
      return cells.size === 1 && cells.has(grainCell(previewX, previewEdge)) ? [] : [{ previewX, cells: [...cells] }];
    });
    expect(mismatched).toEqual([]);
  });
});

describe("applyEffects", () => {
  it("changes nothing when there is no vignette or grain", () => {
    expect(hasEffects(NEUTRAL_ADJUSTMENTS)).toBe(false);
    expect(effected({})).toEqual(frame());
  });

  it("darkens the corners and not the centre with a negative vignette, and the reverse with a positive one", () => {
    const dark = effected({ vignette: -80 });
    expect(at(dark, WIDTH / 2, HEIGHT / 2)).toBe(GREY);
    expect(at(dark, 0, 0)).toBeLessThan(GREY);
    expect(at(dark, 0, 0)).toBeLessThan(at(dark, WIDTH / 4, HEIGHT / 4));
    const light = effected({ vignette: 80 });
    expect(at(light, WIDTH / 2, HEIGHT / 2)).toBe(GREY);
    expect(at(light, WIDTH - 1, HEIGHT - 1)).toBeGreaterThan(GREY);
  });

  it("adds the same grain to every channel of a pixel, repeatably, and leaves alpha alone", () => {
    const grainy = effected({ grain: 100 });
    expect(grainy).toEqual(effected({ grain: 100 }));
    expect(new Set(Array.from({ length: WIDTH }, (_unused, x) => at(grainy, x, 5))).size).toBeGreaterThan(5);
    Array.from({ length: WIDTH }, (_unused, x) => x).forEach((x) => {
      expect(at(grainy, x, 5, 1)).toBe(at(grainy, x, 5, 0));
      expect(at(grainy, x, 5, 3)).toBe(200);
    });
  });
});
