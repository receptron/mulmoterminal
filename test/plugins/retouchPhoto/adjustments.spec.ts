import { describe, it, expect } from "vitest";
import { ADJUSTMENT_SPECS, formatAdjustment, NEUTRAL_ADJUSTMENTS, isNeutral, normalizeAdjustments } from "../../../plugins/retouchPhoto/adjustments";

describe("normalizeAdjustments", () => {
  it.each([undefined, null, "exposure", 3, [], [1, 2]])("treats %j as no adjustments", (raw) => {
    expect(normalizeAdjustments(raw)).toEqual(NEUTRAL_ADJUSTMENTS);
  });

  it("keeps in-range values and fills the missing ones with 0", () => {
    expect(normalizeAdjustments({ exposure: 0.5, saturation: -20 })).toEqual({ ...NEUTRAL_ADJUSTMENTS, exposure: 0.5, saturation: -20 });
  });

  it("clamps every adjustment to its own range, at both ends", () => {
    ADJUSTMENT_SPECS.forEach((spec) => {
      expect(normalizeAdjustments({ [spec.name]: spec.max * 10 })[spec.name]).toBe(spec.max);
      expect(normalizeAdjustments({ [spec.name]: spec.min * 10 })[spec.name]).toBe(spec.min);
      expect(normalizeAdjustments({ [spec.name]: spec.max })[spec.name]).toBe(spec.max);
    });
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, "1", true, null, {}])("treats a value of %j as 0", (value) => {
    expect(normalizeAdjustments({ contrast: value }).contrast).toBe(0);
  });

  it("drops keys that are not adjustments", () => {
    expect(Object.keys(normalizeAdjustments({ exposure: 1, sharpen: 50, __proto__: 1 })).sort()).toEqual(ADJUSTMENT_SPECS.map((spec) => spec.name).sort());
  });

  it("does not hand back the shared neutral object", () => {
    const normalized = normalizeAdjustments(undefined);
    normalized.exposure = 1;
    expect(NEUTRAL_ADJUSTMENTS.exposure).toBe(0);
  });
});

describe("isNeutral", () => {
  it("is true only when every value is 0", () => {
    expect(isNeutral(NEUTRAL_ADJUSTMENTS)).toBe(true);
    ADJUSTMENT_SPECS.forEach((spec) => expect(isNeutral({ ...NEUTRAL_ADJUSTMENTS, [spec.name]: spec.max })).toBe(false));
  });
});

describe("formatAdjustment", () => {
  it("shows exposure to two places, angles with a degree sign, and the rest as they are", () => {
    expect(formatAdjustment("exposure", 1.5)).toBe("1.50");
    expect(formatAdjustment("shadowTintHue", 30)).toBe("30°");
    expect(formatAdjustment("contrast", -12)).toBe("-12");
  });
});
