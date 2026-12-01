import { describe, expect, it } from "vitest";
import { officeDocumentsOpen, officeStartDecided } from "../../../src/composables/officeBarState";

describe("what the office has open", () => {
  it("lets the documents list decide the start once, and not on coming back", () => {
    expect(officeStartDecided()).toBe(false);
    expect(officeStartDecided()).toBe(true);
  });

  it("keeps the documents list open or closed outside the bar that draws it", () => {
    expect(officeDocumentsOpen.value).toBe(false);
    officeDocumentsOpen.value = true;
    expect(officeDocumentsOpen.value).toBe(true);
    officeDocumentsOpen.value = false;
  });
});
