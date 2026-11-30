import { describe, it, expect } from "vitest";
import { isColour, normalizeColour } from "../../../plugins/composeLayers/colour";

describe("normalizeColour", () => {
  it.each([
    ["#ABC", "#aabbcc"],
    [" #a1B2c3 ", "#a1b2c3"],
    ["#a1b2c380", "#a1b2c380"],
    ["#a1b2c3ff", "#a1b2c3"],
    ["#000", "#000000"],
  ])("reads %j as %j", (raw, expected) => {
    expect(normalizeColour(raw)).toBe(expected);
    expect(isColour(expected)).toBe(true);
  });

  it.each([undefined, null, 3, "", "red", "#abcd", "#abcde", "#abcdefg", "abc", "#ggg", "#a1b2c3d", "rgb(0,0,0)"])("refuses %j", (raw) => {
    expect(normalizeColour(raw)).toBeNull();
  });

  it("calls only the one spelling a colour", () => {
    expect(isColour("#ABC")).toBe(false);
    expect(isColour("#aabbccff")).toBe(false);
    expect(isColour(7)).toBe(false);
  });
});
