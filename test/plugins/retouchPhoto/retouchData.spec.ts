import { describe, it, expect } from "vitest";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { NEUTRAL_GEOMETRY } from "../../../plugins/retouchPhoto/geometry";
import { handBackText, isRetouchData, retouchedFileName, shownAdjustments, shownGeometry } from "../../../plugins/retouchPhoto/retouchData";

const data = { imagePath: "/p/a.jpg", adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 0.5 } };

describe("isRetouchData", () => {
  it("accepts a card's data, with or without a note", () => {
    expect(isRetouchData(data)).toBe(true);
    expect(isRetouchData({ ...data, note: "warmer" })).toBe(true);
  });

  it("accepts a card saved before some adjustments existed, and shows those as neutral", () => {
    const older = { imagePath: "/p/a.jpg", adjustments: { exposure: 1, contrast: 10 } };
    expect(isRetouchData(older)).toBe(true);
    if (isRetouchData(older)) expect(shownAdjustments(older, undefined)).toEqual({ ...NEUTRAL_ADJUSTMENTS, exposure: 1, contrast: 10 });
  });

  it("accepts a card with or without geometry, and refuses malformed geometry", () => {
    expect(isRetouchData({ ...data, geometry: { straighten: -2.5 } })).toBe(true);
    expect(isRetouchData({ ...data, geometry: {} })).toBe(true);
    expect(isRetouchData({ ...data, geometry: { straighten: 46 } })).toBe(false);
    expect(isRetouchData({ ...data, geometry: { straighten: Number.NaN } })).toBe(false);
    expect(isRetouchData({ ...data, geometry: { rotate: 90, flipHorizontal: true } })).toBe(true);
    expect(isRetouchData({ ...data, geometry: { rotate: 45 } })).toBe(false);
    expect(isRetouchData({ ...data, geometry: { flipVertical: "no" } })).toBe(false);
    expect(isRetouchData({ ...data, geometry: "level" })).toBe(false);
  });

  it.each([
    ["nothing", undefined],
    ["a string", "x"],
    ["no path", { adjustments: data.adjustments }],
    ["a non-number adjustment", { imagePath: "/p/a.jpg", adjustments: { ...NEUTRAL_ADJUSTMENTS, tint: "1" } }],
    ["a non-string note", { ...data, note: 3 }],
    ["a NaN adjustment", { imagePath: "/p/a.jpg", adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: Number.NaN } }],
    ["an infinite adjustment", { imagePath: "/p/a.jpg", adjustments: { ...NEUTRAL_ADJUSTMENTS, contrast: Number.POSITIVE_INFINITY } }],
  ])("refuses %s", (_label, value) => {
    expect(isRetouchData(value)).toBe(false);
  });

  it("refuses any adjustment just outside its range and accepts both ends of it", () => {
    ADJUSTMENT_SPECS.forEach((spec) => {
      const withValue = (value: number) => ({ imagePath: "/p/a.jpg", adjustments: { ...NEUTRAL_ADJUSTMENTS, [spec.name]: value } });
      expect(isRetouchData(withValue(spec.max + spec.step)), `${spec.name} above max`).toBe(false);
      expect(isRetouchData(withValue(spec.min - spec.step)), `${spec.name} below min`).toBe(false);
      expect(isRetouchData(withValue(spec.max)), `${spec.name} at max`).toBe(true);
      expect(isRetouchData(withValue(spec.min)), `${spec.name} at min`).toBe(true);
    });
  });
});

describe("shownAdjustments", () => {
  it("shows the agent's values until the user has set their own", () => {
    expect(shownAdjustments(data, undefined)).toEqual(data.adjustments);
    expect(shownAdjustments(data, {})).toEqual(data.adjustments);
    expect(shownAdjustments(data, "junk")).toEqual(data.adjustments);
  });

  it("shows the user's values, normalized, once they exist", () => {
    expect(shownAdjustments(data, { adjustments: { contrast: 500 } })).toEqual({ ...NEUTRAL_ADJUSTMENTS, contrast: 100 });
  });
});

describe("shownGeometry", () => {
  it("is upright for a card that has none", () => {
    expect(shownGeometry(data, undefined)).toEqual(NEUTRAL_GEOMETRY);
  });

  it("shows the agent's geometry until the user has set their own, then the user's, normalized", () => {
    const card = { ...data, geometry: { straighten: 3 } };
    expect(shownGeometry(card, { adjustments: {} })).toEqual({ ...NEUTRAL_GEOMETRY, straighten: 3 });
    expect(shownGeometry(card, { geometry: { straighten: -80, rotate: 180 } })).toEqual({ ...NEUTRAL_GEOMETRY, straighten: -45, rotate: 180 });
  });

  it("reads a card saved with straightening only as unrotated and unflipped", () => {
    expect(shownGeometry({ ...data, geometry: { straighten: 3 } }, undefined)).toEqual({ ...NEUTRAL_GEOMETRY, straighten: 3 });
  });
});

describe("handBackText", () => {
  it("names the photo and carries the values as JSON", () => {
    const geometry = { ...NEUTRAL_GEOMETRY, straighten: -1.5, rotate: 90 as const };
    const text = handBackText("/p/a.jpg", data.adjustments, geometry);
    expect(text).toContain("/p/a.jpg");
    expect(text).toContain(JSON.stringify({ adjustments: data.adjustments, geometry }));
  });
});

describe("retouchedFileName", () => {
  it.each([
    ["/p/a.jpg", "a-retouched.jpg"],
    ["/p/IMG_0001.HEIC.png", "IMG_0001.HEIC-retouched.jpg"],
    ["C:\\p\\b.webp", "b-retouched.jpg"],
    ["~/c", "c-retouched.jpg"],
    ["/p/.jpg", "photo-retouched.jpg"],
    ["", "photo-retouched.jpg"],
  ])("%s saves as %s", (imagePath, expected) => {
    expect(retouchedFileName(imagePath)).toBe(expected);
  });
});
