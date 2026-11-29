import { describe, it, expect } from "vitest";
import { coverScale, GEOMETRY_SPECS, isGeometryShape, NEUTRAL_GEOMETRY, normalizeGeometry, toRadians } from "../../../plugins/retouchPhoto/geometry";

const SEED = 20261130;
const CASES = 2000;
const MAX_EDGE_PX = 9000;
const TOLERANCE = 1e-9;
const SHRINK = 1 - 1e-6;

function lcg(seed: number): () => number {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (Math.imul(state.value, 1664525) + 1013904223) >>> 0;
    return state.value / 2 ** 32;
  };
}

type Case = { width: number; height: number; degrees: number };

function generatedCases(): Case[] {
  const random = lcg(SEED);
  const [spec] = GEOMETRY_SPECS;
  return Array.from({ length: CASES }, () => ({
    width: 1 + Math.floor(random() * MAX_EDGE_PX),
    height: 1 + Math.floor(random() * MAX_EDGE_PX),
    degrees: spec.min + random() * (spec.max - spec.min),
  }));
}

/** Where each corner of the output frame falls in the photo, which the canvas turns by `degrees` and enlarges by `scale` about the centre. */
function frameCornersInPhoto({ width, height, degrees }: Case, scale: number): { x: number; y: number }[] {
  const radians = toRadians(degrees);
  const corners = [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  return corners.map(([sx, sy]) => {
    const px = (sx * width) / 2;
    const py = (sy * height) / 2;
    return {
      x: (px * Math.cos(radians) + py * Math.sin(radians)) / scale,
      y: (-px * Math.sin(radians) + py * Math.cos(radians)) / scale,
    };
  });
}

const insidePhoto = (testCase: Case, scale: number): boolean =>
  frameCornersInPhoto(testCase, scale).every(
    ({ x, y }) => Math.abs(x) <= (testCase.width / 2) * (1 + TOLERANCE) && Math.abs(y) <= (testCase.height / 2) * (1 + TOLERANCE),
  );

describe("coverScale", () => {
  it("leaves an upright photo as it is", () => {
    expect(coverScale(4000, 3000, 0)).toBe(1);
  });

  it(`leaves no blank corner, and is the smallest scale that does, over ${CASES} generated photos (seed ${SEED})`, () => {
    const cases = generatedCases();
    const uncovered = cases.filter((testCase) => !insidePhoto(testCase, coverScale(testCase.width, testCase.height, testCase.degrees)));
    const loose = cases.filter(
      (testCase) => testCase.degrees !== 0 && insidePhoto(testCase, coverScale(testCase.width, testCase.height, testCase.degrees) * SHRINK),
    );
    expect(uncovered).toEqual([]);
    expect(loose).toEqual([]);
  });

  it("is the same for a turn either way and for the photo on its side", () => {
    expect(coverScale(4000, 3000, -7)).toBeCloseTo(coverScale(4000, 3000, 7), 12);
    expect(coverScale(3000, 4000, 7)).toBeCloseTo(coverScale(4000, 3000, 7), 12);
  });
});

describe("normalizeGeometry", () => {
  it.each([
    ["nothing", undefined, NEUTRAL_GEOMETRY],
    ["a string", "x", NEUTRAL_GEOMETRY],
    ["a value in range", { straighten: -2.5 }, { straighten: -2.5 }],
    ["a value past the top", { straighten: 90 }, { straighten: 45 }],
    ["a value past the bottom", { straighten: -90 }, { straighten: -45 }],
    ["a non-finite value", { straighten: Number.NaN }, NEUTRAL_GEOMETRY],
    ["a string value", { straighten: "3" }, NEUTRAL_GEOMETRY],
    ["an unknown key", { rotate: 90 }, NEUTRAL_GEOMETRY],
  ])("turns %s into a full, in-range set", (_label, raw, expected) => {
    expect(normalizeGeometry(raw)).toEqual(expected);
  });
});

describe("isGeometryShape", () => {
  it.each([
    ["an empty object, read as upright", {}, true],
    ["the top end", { straighten: 45 }, true],
    ["the bottom end", { straighten: -45 }, true],
    ["a value past the range", { straighten: 45.1 }, false],
    ["a NaN", { straighten: Number.NaN }, false],
    ["an infinite value", { straighten: Number.NEGATIVE_INFINITY }, false],
    ["a string value", { straighten: "1" }, false],
    ["not an object", 3, false],
    ["null", null, false],
  ])("judges %s", (_label, value, expected) => {
    expect(isGeometryShape(value)).toBe(expected);
  });
});
