import { describe, it, expect } from "vitest";
import { markedRange } from "../../../plugins/editVideo/marks";

describe("markedRange", () => {
  it("is the range between the marks, in either order", () => {
    expect(markedRange(2, 5)).toEqual({ from: 2, to: 5 });
    expect(markedRange(5, 2)).toEqual({ from: 2, to: 5 });
  });

  it.each([
    ["no in", null, 5],
    ["no out", 2, null],
    ["neither", null, null],
    ["marks that meet", 3, 3],
    ["marks a hair apart", 3, 3.001],
    ["a mark that is not a number", Number.NaN, 3],
    ["an infinite mark", 1, Number.POSITIVE_INFINITY],
  ])("is none for %s", (_name, markIn, markOut) => {
    expect(markedRange(markIn, markOut)).toBeNull();
  });
});
