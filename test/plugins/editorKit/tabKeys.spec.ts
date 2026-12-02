import { describe, expect, it } from "vitest";
import { tabAfterKey } from "../../../plugins/editorKit/tabKeys";

const TABS: readonly string[] = ["a", "b", "c"];

describe("tabAfterKey", () => {
  it("steps with the arrows and wraps at either end", () => {
    expect(tabAfterKey(TABS, "a", "ArrowRight")).toBe("b");
    expect(tabAfterKey(TABS, "c", "ArrowRight")).toBe("a");
    expect(tabAfterKey(TABS, "a", "ArrowLeft")).toBe("c");
  });

  it("goes to the ends with Home and End", () => {
    expect(tabAfterKey(TABS, "b", "Home")).toBe("a");
    expect(tabAfterKey(TABS, "b", "End")).toBe("c");
  });

  it("answers null for another key, a tab that is not in the bar, or no tabs", () => {
    expect(tabAfterKey(TABS, "a", "Enter")).toBeNull();
    expect(tabAfterKey(TABS, "z", "ArrowRight")).toBeNull();
    expect(tabAfterKey([], "a", "End")).toBeNull();
  });
});
