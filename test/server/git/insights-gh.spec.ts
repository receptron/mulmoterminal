// @vitest-environment node
import { describe, it, expect } from "vitest";
import { insightsGhError } from "../../../server/git/insights-gh.js";

const LIMIT = 300;

describe("insightsGhError", () => {
  it("says what gh said, trimmed", () => {
    expect(insightsGhError("  HTTP 502 \n", "the tags of o/r")).toBe("HTTP 502");
  });

  it.each(["", " \n\t"])("names what could not be read when gh said nothing (%j)", (stderr) => {
    expect(insightsGhError(stderr, "the tags of o/r")).toBe("gh could not read the tags of o/r");
  });

  it("cuts either sentence at the limit, after the trim", () => {
    expect(insightsGhError(`   ${"x".repeat(LIMIT)}y`, "it")).toBe("x".repeat(LIMIT));
    expect(insightsGhError("", "y".repeat(LIMIT))).toHaveLength(LIMIT);
  });
});
