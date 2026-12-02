import { describe, expect, it } from "vitest";
import { rangeFill } from "../../../plugins/editorKit/rangeFill";

const fill = (start: string, end: string) => ({ "--ek-fill-start": start, "--ek-fill-end": end });

describe("rangeFill", () => {
  it("colours from the resting value to the current one, either side of it", () => {
    expect(rangeFill(50, -100, 100)).toEqual(fill("50%", "75%"));
    expect(rangeFill(-100, -100, 100)).toEqual(fill("0%", "50%"));
  });

  it("colours nothing at rest", () => {
    expect(rangeFill(0, -100, 100)).toEqual(fill("50%", "50%"));
  });

  it("measures from the minimum for a range that only goes up", () => {
    expect(rangeFill(25, 0, 100, 0)).toEqual(fill("0%", "25%"));
  });

  it("keeps a value or a rest outside the range on the track", () => {
    expect(rangeFill(500, -100, 100)).toEqual(fill("50%", "100%"));
    expect(rangeFill(10, 0, 100, -50)).toEqual(fill("0%", "10%"));
  });

  it("colours nothing for a range with no span, or a value that is not a number", () => {
    expect(rangeFill(5, 10, 10)).toEqual(fill("0%", "0%"));
    expect(rangeFill(5, 10, 0)).toEqual(fill("0%", "0%"));
    expect(rangeFill(Number.NaN, 0, 100)).toEqual(fill("0%", "0%"));
  });
});
