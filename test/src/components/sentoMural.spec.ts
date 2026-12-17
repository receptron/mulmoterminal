import { describe, expect, it } from "vitest";
import { SENTO_MURALS, sentoMuralFor } from "../../../src/components/cpuHeat/sentoMural";

describe("sentoMuralFor", () => {
  it("cycles through every mural as the seed counts up", () => {
    const seeds = Array.from({ length: SENTO_MURALS.length * 3 }, (_, seed) => seed);
    expect(seeds.map(sentoMuralFor)).toEqual([...SENTO_MURALS, ...SENTO_MURALS, ...SENTO_MURALS]);
  });

  it("handles a full 32-bit hash", () => {
    expect(SENTO_MURALS).toContain(sentoMuralFor(0xffffffff));
  });

  it.each([-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 2])("falls back to the first mural for %s", (seed) => {
    expect(sentoMuralFor(seed)).toBe(SENTO_MURALS[0]);
  });
});
