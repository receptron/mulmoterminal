import { describe, it, expect } from "vitest";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { handBackText, isRetouchData, retouchedFileName, shownAdjustments } from "../../../plugins/retouchPhoto/retouchData";

const data = { imagePath: "/p/a.jpg", adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 0.5 } };

describe("isRetouchData", () => {
  it("accepts a card's data, with or without a note", () => {
    expect(isRetouchData(data)).toBe(true);
    expect(isRetouchData({ ...data, note: "warmer" })).toBe(true);
  });

  it.each([
    ["nothing", undefined],
    ["a string", "x"],
    ["no path", { adjustments: data.adjustments }],
    ["a missing adjustment", { imagePath: "/p/a.jpg", adjustments: { exposure: 1 } }],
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

describe("handBackText", () => {
  it("names the photo and carries the values as JSON", () => {
    const text = handBackText("/p/a.jpg", data.adjustments);
    expect(text).toContain("/p/a.jpg");
    expect(text).toContain(JSON.stringify(data.adjustments));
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
