import { describe, it, expect, vi, afterEach } from "vitest";
import { parseContextDisplay } from "../../../src/composables/useContextChipDisplay";

const KEY = "cellContextChipDisplay";

async function freshDisplay() {
  vi.resetModules();
  return (await import("../../../src/composables/useContextChipDisplay")).useContextChipDisplay();
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("parseContextDisplay", () => {
  it.each([
    [null, "percent"],
    ["", "percent"],
    ["garbage", "percent"],
    ["Remaining", "percent"],
    ["percent", "percent"],
    ["remaining", "remaining"],
  ])("reads a stored %j as %s", (stored, expected) => {
    expect(parseContextDisplay(stored)).toBe(expected);
  });
});

describe("useContextChipDisplay", () => {
  it("shows the percentage when nothing is stored", async () => {
    expect((await freshDisplay()).contextDisplay.value).toBe("percent");
  });

  it("flips both ways and remembers the choice for the next page", async () => {
    const first = await freshDisplay();
    first.toggleContextDisplay();
    expect(first.contextDisplay.value).toBe("remaining");
    expect(localStorage.getItem(KEY)).toBe("remaining");
    expect((await freshDisplay()).contextDisplay.value).toBe("remaining");
    first.toggleContextDisplay();
    expect(localStorage.getItem(KEY)).toBe("percent");
  });

  it("falls back to the percentage, and still flips, when storage throws", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const display = await freshDisplay();
    expect(display.contextDisplay.value).toBe("percent");
    display.toggleContextDisplay();
    expect(display.contextDisplay.value).toBe("remaining");
  });
});
