import { describe, it, expect } from "vitest";
import { canvasFollowState, newestCardLandingPx } from "../../src/utils/canvasFollow";

const box = (scrollHeight: number, clientHeight: number) => ({ scrollTop: 0, scrollHeight, clientHeight });

describe("newestCardLandingPx", () => {
  it("lands on the top of a card taller than the pane", () => {
    expect(newestCardLandingPx(box(2000, 400), 300, 0)).toBe(300);
  });

  it("ends the pane when the card is shorter than what is left below its top", () => {
    expect(newestCardLandingPx(box(1000, 400), 700, 0)).toBe(600);
  });

  it("subtracts the pane's top padding, so a card sits where the first one does", () => {
    expect(newestCardLandingPx(box(2000, 400), 312, 12)).toBe(300);
    expect(newestCardLandingPx(box(2000, 400), 12, 12)).toBe(0);
  });

  it("never lands above the start of the pane", () => {
    expect(newestCardLandingPx(box(2000, 400), 5, 12)).toBe(0);
  });

  it("lands at the start when nothing overflows", () => {
    expect(newestCardLandingPx(box(300, 400), 100, 0)).toBe(0);
  });

  it("falls back to the end with no card or an unusable card position", () => {
    expect(newestCardLandingPx(box(1000, 400), null, 0)).toBe(600);
    expect(newestCardLandingPx(box(1000, 400), Number.NaN, 0)).toBe(600);
    expect(newestCardLandingPx(box(1000, 400), Number.POSITIVE_INFINITY, 0)).toBe(600);
  });

  it("treats an unusable padding as none", () => {
    expect(newestCardLandingPx(box(2000, 400), 300, Number.NaN)).toBe(300);
  });

  it("lands at the start when the pane cannot be measured", () => {
    expect(newestCardLandingPx(box(Number.NaN, 400), 300, 0)).toBe(0);
    expect(newestCardLandingPx(box(1000, Number.NaN), null, 0)).toBe(0);
  });
});

describe("canvasFollowState", () => {
  const LANDING_PX = 300;
  const THRESHOLD_PX = 80;

  it("is landed at the landing position and within the threshold either side", () => {
    expect(canvasFollowState(300, LANDING_PX, THRESHOLD_PX)).toBe("landed");
    expect(canvasFollowState(220, LANDING_PX, THRESHOLD_PX)).toBe("landed");
    expect(canvasFollowState(380, LANDING_PX, THRESHOLD_PX)).toBe("landed");
  });

  it("is away above the threshold", () => {
    expect(canvasFollowState(219, LANDING_PX, THRESHOLD_PX)).toBe("away");
    expect(canvasFollowState(0, LANDING_PX, THRESHOLD_PX)).toBe("away");
  });

  it("is reading below the threshold, inside a tall newest card", () => {
    expect(canvasFollowState(381, LANDING_PX, THRESHOLD_PX)).toBe("reading");
  });

  // At the end of the pane there is nothing below the landing position, so a short newest card
  // reduces to the old "within the threshold of the end" rule.
  it("matches the old end-of-pane rule when the landing is the end", () => {
    const endPx = 600;
    expect(canvasFollowState(600, endPx, THRESHOLD_PX)).toBe("landed");
    expect(canvasFollowState(520, endPx, THRESHOLD_PX)).toBe("landed");
    expect(canvasFollowState(519, endPx, THRESHOLD_PX)).toBe("away");
  });

  it("counts a position it cannot compare as landed", () => {
    expect(canvasFollowState(Number.NaN, LANDING_PX, THRESHOLD_PX)).toBe("landed");
    expect(canvasFollowState(0, Number.NaN, THRESHOLD_PX)).toBe("landed");
    expect(canvasFollowState(0, LANDING_PX, Number.NaN)).toBe("landed");
  });
});
