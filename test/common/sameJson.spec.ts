import { describe, it, expect } from "vitest";
import { sameJson } from "../../common/sameJson";

describe("sameJson", () => {
  it.each([
    [1, 1],
    [null, null],
    [[], []],
    [{}, {}],
    [
      ["a", { b: [1] }],
      ["a", { b: [1] }],
    ],
    [
      { a: 1, b: 2 },
      { b: 2, a: 1 },
    ],
    [{ a: 1, b: undefined }, { a: 1 }],
  ])("%j is %j", (left, right) => {
    expect(sameJson(left, right)).toBe(true);
    expect(sameJson(right, left)).toBe(true);
  });

  it.each([
    [1, "1"],
    [null, undefined],
    [null, {}],
    [[], {}],
    [["a"], []],
    [
      ["a", "b"],
      ["b", "a"],
    ],
    [["a"], { 0: "a" }],
    [{ a: 1 }, { b: 1 }],
    [{ a: 1 }, { a: 1, b: null }],
    [{ toString: undefined, a: 1 }, { a: 2 }],
    [{ constructor: Object }, { a: 1 }],
    [[{ a: [1] }], [{ a: [2] }]],
  ])("%j is not %j", (left, right) => {
    expect(sameJson(left, right)).toBe(false);
    expect(sameJson(right, left)).toBe(false);
  });
});
