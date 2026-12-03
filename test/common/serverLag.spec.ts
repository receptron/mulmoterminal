import { describe, it, expect } from "vitest";
import { LAG_BAD_MS, LAG_SAMPLES_KEPT, LAG_SHOWN_MS, lagOf, lagReadout, readLagMs, withSample } from "../../common/serverLag";

describe("withSample and lagOf", () => {
  it("keeps the newest samples and reads the worst of them", () => {
    const kept = Array.from({ length: LAG_SAMPLES_KEPT + 2 }, (_unused, n) => n).reduce<number[]>((samples, n) => withSample(samples, n * 10), []);
    expect(kept).toHaveLength(LAG_SAMPLES_KEPT);
    expect(kept[0]).toBe(20);
    expect(lagOf(kept)).toBe((LAG_SAMPLES_KEPT + 1) * 10);
  });

  it("forgets a spike once it has aged out", () => {
    const spiked = withSample([], 5000);
    const after = Array.from({ length: LAG_SAMPLES_KEPT }).reduce<number[]>((samples) => withSample(samples, 1), spiked);
    expect(lagOf(after)).toBe(1);
  });

  it.each([Number.NaN, -1, Number.POSITIVE_INFINITY])("ignores a sample that is not a duration (%s)", (bad) => {
    expect(withSample([3], bad)).toEqual([3]);
  });

  it("has no reading before the first sample", () => {
    expect(lagOf([])).toBeNull();
  });
});

describe("readLagMs", () => {
  it("reads a lag from the load body", () => {
    expect(readLagMs({ load: null, lagMs: 812 })).toBe(812);
    expect(readLagMs({ load: null, lagMs: 0 })).toBe(0);
  });

  it.each([null, "x", {}, { lagMs: null }, { lagMs: "800" }, { lagMs: -5 }, { lagMs: Number.NaN }])("is null for %j", (body) => {
    expect(readLagMs(body)).toBeNull();
  });
});

describe("lagReadout", () => {
  it("shows nothing below the threshold or without a reading", () => {
    expect(lagReadout(null)).toBeNull();
    expect(lagReadout(LAG_SHOWN_MS - 1)).toBeNull();
  });

  it("shows seconds, amber from the threshold and red from the bad mark", () => {
    expect(lagReadout(LAG_SHOWN_MS)).toEqual({ seconds: "0.5", tone: "amber" });
    expect(lagReadout(LAG_BAD_MS - 1)?.tone).toBe("amber");
    expect(lagReadout(LAG_BAD_MS)).toEqual({ seconds: "2.0", tone: "err" });
    expect(lagReadout(13_900)?.seconds).toBe("13.9");
  });
});
