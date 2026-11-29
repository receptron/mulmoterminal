import { describe, it, expect } from "vitest";
import {
  coverScale,
  GEOMETRY_SPECS,
  isGeometryShape,
  NEUTRAL_GEOMETRY,
  normalizeGeometry,
  onScreen,
  orientedSize,
  toQuarterTurn,
  toRadians,
  turnedOnScreen,
} from "../../../plugins/retouchPhoto/geometry";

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
    ["a value in range", { straighten: -2.5 }, { ...NEUTRAL_GEOMETRY, straighten: -2.5 }],
    ["a value past the top", { straighten: 90 }, { ...NEUTRAL_GEOMETRY, straighten: 45 }],
    ["a value past the bottom", { straighten: -90 }, { ...NEUTRAL_GEOMETRY, straighten: -45 }],
    ["a quarter turn", { rotate: 90 }, { ...NEUTRAL_GEOMETRY, rotate: 90 }],
    ["a turn the other way, as its clockwise equal", { rotate: -90 }, { ...NEUTRAL_GEOMETRY, rotate: 270 }],
    ["a full turn, as none", { rotate: 360 }, NEUTRAL_GEOMETRY],
    ["a turn off the quarter, to the nearest quarter", { rotate: 100 }, { ...NEUTRAL_GEOMETRY, rotate: 90 }],
    ["a non-finite turn", { rotate: Number.POSITIVE_INFINITY }, NEUTRAL_GEOMETRY],
    ["a string turn", { rotate: "90" }, NEUTRAL_GEOMETRY],
    ["both flips on", { flipHorizontal: true, flipVertical: true }, { ...NEUTRAL_GEOMETRY, flipHorizontal: true, flipVertical: true }],
    ["flips that are not true", { flipHorizontal: "true", flipVertical: 1 }, NEUTRAL_GEOMETRY],
    [
      "a crop past the frame, pulled inside",
      { crop: { x: 0.8, y: 0, width: 0.5, height: 1 } },
      { ...NEUTRAL_GEOMETRY, crop: { x: 0.5, y: 0, width: 0.5, height: 1 } },
    ],
    ["a non-finite value", { straighten: Number.NaN }, NEUTRAL_GEOMETRY],
    ["a string value", { straighten: "3" }, NEUTRAL_GEOMETRY],
    ["an unknown key", { crop: 1 }, NEUTRAL_GEOMETRY],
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
    ["every quarter turn and both flips", { rotate: 270, flipHorizontal: true, flipVertical: false }, true],
    ["a turn that is not a quarter", { rotate: 45 }, false],
    ["a turn of a full circle", { rotate: 360 }, false],
    ["a string turn", { rotate: "90" }, false],
    ["a flip that is not a boolean", { flipVertical: "yes" }, false],
    ["a crop inside the frame", { crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } }, true],
    ["a crop past the frame", { crop: { x: 0.6, y: 0, width: 0.5, height: 1 } }, false],
    ["a crop that is not a rect", { crop: "square" }, false],
    ["not an object", 3, false],
    ["null", null, false],
  ])("judges %s", (_label, value, expected) => {
    expect(isGeometryShape(value)).toBe(expected);
  });
});

describe("orientedSize", () => {
  it.each([
    [0, { width: 4, height: 3 }],
    [90, { width: 3, height: 4 }],
    [180, { width: 4, height: 3 }],
    [270, { width: 3, height: 4 }],
  ] as const)("a turn of %s degrees gives %j", (rotate, expected) => {
    expect(orientedSize(4, 3, rotate)).toEqual(expected);
  });
});

describe("toQuarterTurn", () => {
  it.each([
    [0, 0],
    [90, 90],
    [-90, 270],
    [-180, 180],
    [450, 90],
    [-720, 0],
    [44, 0],
    [46, 90],
  ])("%s degrees is the quarter turn %s", (degrees, expected) => {
    expect(toQuarterTurn(degrees)).toBe(expected);
  });
});

describe("onScreen and turnedOnScreen", () => {
  it.each([
    [false, false, 3, 90],
    [true, false, -3, 0],
    [false, true, -3, 0],
    [true, true, 3, 90],
  ])("flips %s/%s show a stored 3 degrees as %s, and turn right from 0 to %s", (flipHorizontal, flipVertical, shown, turned) => {
    const geometry = { ...NEUTRAL_GEOMETRY, flipHorizontal, flipVertical };
    expect(onScreen(geometry, 3)).toBe(shown);
    expect(onScreen(geometry, onScreen(geometry, 3))).toBe(3);
    expect(turnedOnScreen(geometry, 1)).toBe(turned === 0 ? 270 : turned);
  });

  it("never shows an upright angle as -0", () => {
    expect(Object.is(onScreen({ ...NEUTRAL_GEOMETRY, flipHorizontal: true }, 0), 0)).toBe(true);
  });
});
