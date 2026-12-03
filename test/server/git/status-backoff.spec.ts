// @vitest-environment node
import { describe, it, expect } from "vitest";
import { MAX_REUSE_MS, REUSE_FACTOR, SLOW_READ_MS, mayReuse, reuseWindowMs } from "../../../server/git/status-backoff.js";

describe("reuseWindowMs", () => {
  it.each([0, 5, SLOW_READ_MS - 1])("never reuses a quick read (%i ms)", (readMs) => {
    expect(reuseWindowMs(readMs)).toBe(0);
  });

  it("reuses a slow read in proportion to how slow it was", () => {
    expect(reuseWindowMs(SLOW_READ_MS)).toBe(SLOW_READ_MS * REUSE_FACTOR);
    expect(reuseWindowMs(2500)).toBe(2500 * REUSE_FACTOR);
  });

  it("caps the window", () => {
    expect(reuseWindowMs(MAX_REUSE_MS)).toBe(MAX_REUSE_MS);
    expect(reuseWindowMs(14_000)).toBe(MAX_REUSE_MS);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1])("does not reuse on a duration that is not one (%s)", (readMs) => {
    expect(reuseWindowMs(readMs)).toBe(0);
  });
});

describe("mayReuse", () => {
  const slow = { readMs: 2000, endedAt: 100_000 };

  it("reuses a slow read inside its window, and not after", () => {
    expect(mayReuse(slow, 100_000, false)).toBe(true);
    expect(mayReuse(slow, 100_000 + 2000 * REUSE_FACTOR - 1, false)).toBe(true);
    expect(mayReuse(slow, 100_000 + 2000 * REUSE_FACTOR, false)).toBe(false);
  });

  it("never reuses for a forced read, a quick read, or no read at all", () => {
    expect(mayReuse(slow, 100_000, true)).toBe(false);
    expect(mayReuse({ readMs: 50, endedAt: 100_000 }, 100_000, false)).toBe(false);
    expect(mayReuse(undefined, 100_000, false)).toBe(false);
  });

  // A clock that went back (the machine's time corrected) must not make an old read look fresh.
  it("does not reuse a read that finished after now", () => {
    expect(mayReuse(slow, 99_000, false)).toBe(false);
  });
});
