// @vitest-environment node
import { describe, it, expect } from "vitest";
import { parseJsonIfLossless } from "../../../server/files/json-lossless.js";

describe("parseJsonIfLossless", () => {
  it.each([
    ['{"a":1,"b":[0.1,-2.5e3],"c":"9007199254740993"}', { a: 1, b: [0.1, -2500], c: "9007199254740993" }],
    ['{"max":9007199254740991,"min":-9007199254740991}', { max: 9007199254740991, min: -9007199254740991 }],
    ["null", null],
    ["[]", []],
  ])("parses %s", (text, value) => {
    expect(parseJsonIfLossless(text)).toEqual({ value });
  });

  // A rewrite from these values would change the user's number.
  it.each(['{"a":9007199254740993}', '{"a":-9007199254740993}', '{"a":1e400}', '{"deep":{"x":[1e308,1e400]}}', "12345678901234567890"])(
    "refuses %s",
    (text) => {
      expect(parseJsonIfLossless(text)).toBeNull();
    },
  );

  it.each(["", "{", "not json", '{"a":1,}'])("refuses text that is not JSON: %j", (text) => {
    expect(parseJsonIfLossless(text)).toBeNull();
  });
});
