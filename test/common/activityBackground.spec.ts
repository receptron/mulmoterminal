import { describe, it, expect } from "vitest";
import { backgroundOf } from "../../common/activityBackground";

describe("backgroundOf", () => {
  it.each([1, 2, 40])("keeps a positive count: %d", (value) => {
    expect(backgroundOf(value)).toBe(value);
  });

  it.each([undefined, null, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "2", true, {}, []])("reads anything else as none: %j", (value) => {
    expect(backgroundOf(value)).toBe(0);
  });
});
