import { describe, it, expect } from "vitest";
import { focusChatOnMount } from "../../../src/components/chatFocus";

describe("focusChatOnMount", () => {
  it("takes the keyboard only for the enlarged cell or the user's own toggle (#3626)", () => {
    expect(focusChatOnMount({ expanded: false, toggledByUser: false })).toBe(false);
    expect(focusChatOnMount({ expanded: true, toggledByUser: false })).toBe(true);
    expect(focusChatOnMount({ expanded: false, toggledByUser: true })).toBe(true);
    expect(focusChatOnMount({ expanded: true, toggledByUser: true })).toBe(true);
  });
});
