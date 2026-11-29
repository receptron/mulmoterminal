import { describe, it, expect } from "vitest";
import { isNearBottom, STICK_WITHIN_PX } from "../../../src/components/chatScroll";

const box = (scrollHeight: number, scrollTop: number, clientHeight: number) => ({ scrollHeight, scrollTop, clientHeight });

describe("isNearBottom", () => {
  it("is at the bottom at the end, and within the stick distance of it", () => {
    expect(isNearBottom(box(1000, 400, 600))).toBe(true);
    expect(isNearBottom(box(1000, 400 - STICK_WITHIN_PX + 1, 600))).toBe(true);
    // Content shorter than the view: nothing to scroll, so the newest is in view.
    expect(isNearBottom(box(100, 0, 600))).toBe(true);
  });

  it("is not at the bottom at the stick distance or further up", () => {
    expect(isNearBottom(box(1000, 400 - STICK_WITHIN_PX, 600))).toBe(false);
    expect(isNearBottom(box(1000, 0, 600))).toBe(false);
    // The view shrank under a reader at the bottom: scrollTop kept, the bottom now hidden.
    expect(isNearBottom(box(1000, 400, 300))).toBe(false);
  });

  it("takes no scroller as the bottom, and a reading that is not a number as not", () => {
    expect(isNearBottom(null)).toBe(true);
    expect(isNearBottom(box(Number.NaN, 0, 600))).toBe(false);
    expect(isNearBottom(box(Number.POSITIVE_INFINITY, 0, 600))).toBe(false);
    expect(isNearBottom(box(1000, Number.NaN, 600))).toBe(false);
  });

  it("uses the distance it is given", () => {
    expect(isNearBottom(box(1000, 390, 600), 5)).toBe(false);
    expect(isNearBottom(box(1000, 398, 600), 5)).toBe(true);
  });
});
