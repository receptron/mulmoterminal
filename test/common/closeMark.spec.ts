// A server's closes are counted from its start, so two counts compare only within one server (#4216).
import { describe, expect, it } from "vitest";
import { isLaterClose, type CloseMark } from "../../common/closeMark";

const mark = (server: string, count: number): CloseMark => ({ server, count });

describe("isLaterClose", () => {
  it.each([
    [2, 1, true],
    [1, 1, false],
    [1, 2, false],
  ])("compares %i with %i of one server", (count, than, expected) => {
    expect(isLaterClose(mark("a", count), mark("a", than))).toBe(expected);
  });

  it.each([1, 2, 3])("does not say %i of another server came later", (count) => {
    expect(isLaterClose(mark("b", count), mark("a", 2))).toBe(false);
  });
});
