// @vitest-environment node
import { describe, it, expect } from "vitest";
import { parseYears, yearsText } from "../../../../server/backends/dataSources/years";

describe("parseYears", () => {
  it("reads a year or a span", () => {
    expect(parseYears("2024")).toEqual([2024, 2024]);
    expect(parseYears(" 2015-2024 ")).toEqual([2015, 2024]);
  });

  it.each(["", "24", "202401", "2024-2015", "2015-2020-2024", "2015-", "abcd"])("refuses %j", (text) => {
    expect(parseYears(text)).toBeNull();
  });
});

describe("yearsText", () => {
  it("writes one year alone and a span with a dash", () => {
    expect(yearsText([2024, 2024])).toBe("2024");
    expect(yearsText([2015, 2024])).toBe("2015-2024");
  });
});
