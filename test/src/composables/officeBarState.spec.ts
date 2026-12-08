import { describe, expect, it } from "vitest";
import { officeStartDecided } from "../../../src/composables/officeBarState";

describe("where the office starts", () => {
  it("is decided once, and not again on coming back", () => {
    expect(officeStartDecided()).toBe(false);
    expect(officeStartDecided()).toBe(true);
  });
});
