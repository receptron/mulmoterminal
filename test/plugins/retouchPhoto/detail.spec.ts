import { describe, it, expect } from "vitest";
import { NEUTRAL_ADJUSTMENTS, type Adjustments } from "../../../plugins/retouchPhoto/adjustments";
import { applyDetail, blurChannel, hasDetail, radiusFor } from "../../../plugins/retouchPhoto/detail";

const WIDTH = 40;
const HEIGHT = 30;
const ALPHA = 200;
const SEED = 20261203;

function lcg(seed: number): () => number {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (Math.imul(state.value, 1664525) + 1013904223) >>> 0;
    return state.value / 2 ** 32;
  };
}

/** A grey frame given by `level(x, y)`, the same on every channel, with a fixed alpha. */
function frame(level: (x: number, y: number) => number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  Array.from({ length: WIDTH * HEIGHT }, (_unused, index) => {
    const value = level(index % WIDTH, Math.floor(index / WIDTH));
    pixels.set([value, value, value, ALPHA], index * 4);
  });
  return pixels;
}

const detailed = (pixels: Uint8ClampedArray, adjustment: Partial<Adjustments>): Uint8ClampedArray => {
  const copy = new Uint8ClampedArray(pixels);
  applyDetail(copy, WIDTH, HEIGHT, { ...NEUTRAL_ADJUSTMENTS, ...adjustment });
  return copy;
};

const at = (pixels: Uint8ClampedArray, x: number, y: number): number => pixels[(y * WIDTH + x) * 4] ?? Number.NaN;

const LEFT = 60;
const RIGHT = 180;
const edge = () => frame((x) => (x < WIDTH / 2 ? LEFT : RIGHT));

function spreadOf(pixels: Uint8ClampedArray): number {
  const values = Array.from({ length: WIDTH * HEIGHT }, (_unused, index) => pixels[index * 4] ?? 0);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

describe("blurChannel", () => {
  it("leaves a flat channel flat", () => {
    expect(blurChannel(new Uint8ClampedArray(WIDTH * HEIGHT).fill(90), WIDTH, HEIGHT, 3)).toEqual(new Uint8ClampedArray(WIDTH * HEIGHT).fill(90));
  });

  it("spreads a point evenly around it and leaves its input alone", () => {
    const point = new Uint8ClampedArray(WIDTH * HEIGHT);
    point[15 * WIDTH + 20] = 255;
    const blurred = blurChannel(point, WIDTH, HEIGHT, 2);
    expect(point[15 * WIDTH + 20]).toBe(255);
    expect(blurred[15 * WIDTH + 20]).toBeLessThan(255);
    expect(blurred[15 * WIDTH + 18]).toBe(blurred[15 * WIDTH + 22]);
    expect(blurred[13 * WIDTH + 20]).toBe(blurred[17 * WIDTH + 20]);
  });
});

describe("radiusFor", () => {
  it("scales with the long edge from its size at 1600 px, and is never below 1", () => {
    expect(radiusFor(2, 1600)).toBe(2);
    expect(radiusFor(2, 8000)).toBe(10);
    expect(radiusFor(1, 200)).toBe(1);
  });
});

describe("applyDetail", () => {
  it("does nothing at zero, and nothing to a flat frame whatever the settings", () => {
    expect(hasDetail(NEUTRAL_ADJUSTMENTS)).toBe(false);
    const flat = frame(() => 120);
    expect(detailed(flat, {})).toEqual(flat);
    expect(detailed(flat, { sharpness: 100, definition: 100, noiseReduction: 100 })).toEqual(flat);
  });

  it("sharpness steepens an edge: the dark side darker and the light side lighter next to it", () => {
    const sharp = detailed(edge(), { sharpness: 100 });
    expect(at(sharp, WIDTH / 2 - 1, 10)).toBeLessThan(LEFT);
    expect(at(sharp, WIDTH / 2, 10)).toBeGreaterThan(RIGHT);
    expect(at(sharp, 2, 10)).toBe(LEFT);
  });

  it("definition lifts contrast over a wider band around an edge than sharpness does, on a reference-size frame", () => {
    const REFERENCE_WIDTH = 1600;
    const ROWS = 8;
    const wide = new Uint8ClampedArray(REFERENCE_WIDTH * ROWS * 4);
    Array.from({ length: REFERENCE_WIDTH * ROWS }, (_unused, index) => {
      const value = index % REFERENCE_WIDTH < REFERENCE_WIDTH / 2 ? LEFT : RIGHT;
      wide.set([value, value, value, ALPHA], index * 4);
    });
    const run = (adjustment: Partial<Adjustments>) => {
      const copy = new Uint8ClampedArray(wide);
      applyDetail(copy, REFERENCE_WIDTH, ROWS, { ...NEUTRAL_ADJUSTMENTS, ...adjustment });
      return (x: number) => copy[(4 * REFERENCE_WIDTH + x) * 4] ?? Number.NaN;
    };
    const reach = REFERENCE_WIDTH / 2 - 10;
    expect(run({ sharpness: 100 })(reach)).toBe(LEFT);
    expect(run({ definition: 100 })(reach)).toBeLessThan(LEFT);
  });

  it(`noise reduction calms a noisy flat area and keeps a strong edge (seed ${SEED})`, () => {
    const next = lcg(SEED);
    const NOISE = 10;
    const noisy = frame((x) => (x < WIDTH / 2 ? LEFT : RIGHT) + Math.round((next() * 2 - 1) * NOISE));
    const calmed = detailed(noisy, { noiseReduction: 100 });
    const leftHalf = (pixels: Uint8ClampedArray) => frame((x, y) => (x < WIDTH / 2 - 4 ? at(pixels, x, y) : LEFT));
    expect(spreadOf(leftHalf(calmed))).toBeLessThan(spreadOf(leftHalf(noisy)) / 2);
    const acrossEdge = (pixels: Uint8ClampedArray) => at(pixels, WIDTH / 2, 10) - at(pixels, WIDTH / 2 - 1, 10);
    expect(acrossEdge(calmed)).toBeGreaterThan(acrossEdge(noisy) * 0.8);
  });

  it("leaves alpha alone", () => {
    const result = detailed(edge(), { sharpness: 100, definition: 100, noiseReduction: 100 });
    expect(Array.from({ length: WIDTH * HEIGHT }, (_unused, index) => result[index * 4 + 3]).every((alpha) => alpha === ALPHA)).toBe(true);
  });
});
