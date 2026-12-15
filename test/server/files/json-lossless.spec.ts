// @vitest-environment node
import { describe, it, expect } from "vitest";
import { canonicalDecimal, parseJsonIfLossless } from "../../../server/files/json-lossless.js";

describe("parseJsonIfLossless", () => {
  it.each([
    ['{"a":1.50,"b":1E+2,"c":-0,"d":0.000,"e":12.340e-3}', { a: 1.5, b: 100, c: -0, d: 0, e: 0.01234 }],
    ['{"a":1,"b":[0.1,-2.5e3],"c":"9007199254740993"}', { a: 1, b: [0.1, -2500], c: "9007199254740993" }],
    ['{"max":9007199254740991,"min":-9007199254740991}', { max: 9007199254740991, min: -9007199254740991 }],
    ["null", null],
    ["[]", []],
  ])("parses %s", (text, value) => {
    expect(parseJsonIfLossless(text)).toEqual({ value });
  });

  // A rewrite from these values would change the user's number.
  it.each([
    '{"a":9007199254740993}',
    '{"a":-9007199254740993}',
    '{"a":1e400}',
    '{"a":1e-400}',
    '{"a":1.0000000000000001}',
    '{"a":0.1234567890123456789}',
    '{"deep":{"x":[1e308,1e400]}}',
    "12345678901234567890",
  ])("refuses %s", (text) => {
    expect(parseJsonIfLossless(text)).toBeNull();
  });

  it.each(["", "{", "not json", '{"a":1,}'])("refuses text that is not JSON: %j", (text) => {
    expect(parseJsonIfLossless(text)).toBeNull();
  });
});

describe("canonicalDecimal", () => {
  it.each([
    ["1.5", "15e-1"],
    ["1.50", "15e-1"],
    ["15e-1", "15e-1"],
    ["100", "1e2"],
    ["1E+2", "1e2"],
    ["0", "0"],
    ["-0", "0"],
    ["0.000", "0"],
    ["-12.340e-3", "-1234e-5"],
  ])("spells %s as %s", (text, canonical) => {
    expect(canonicalDecimal(text)).toBe(canonical);
  });

  it.each(["Infinity", "NaN", "", "1.", ".5", "1e"])("refuses %j", (text) => {
    expect(canonicalDecimal(text)).toBeNull();
  });
});
