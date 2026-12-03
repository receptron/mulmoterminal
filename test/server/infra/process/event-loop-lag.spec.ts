// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// A histogram the test fills: `max` in nanoseconds, as perf_hooks reports it.
const histogram = { max: 0, enabled: 0, resets: 0, enable: () => (histogram.enabled += 1), reset: () => (histogram.resets += 1) };
const created: number[] = [];
vi.mock("node:perf_hooks", () => ({
  monitorEventLoopDelay: (opts: { resolution: number }) => {
    created.push(opts.resolution);
    return histogram;
  },
}));

const { startEventLoopLag, serverLagMs } = await import("../../../../server/infra/process/event-loop-lag.js");

const PERIOD_MS = 10_000;
const NS_PER_MS = 1e6;
const stallOf = async (ms: number) => {
  histogram.max = ms * NS_PER_MS;
  await vi.advanceTimersByTimeAsync(PERIOD_MS);
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("the event loop lag sampler", () => {
  it("reads each period's longest stall in ms, keeps a minute of them, resets the histogram, and starts once", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(serverLagMs()).toBeNull();
    startEventLoopLag();
    startEventLoopLag();
    expect(created).toHaveLength(1);
    expect(histogram.enabled).toBe(1);

    await stallOf(1200);
    expect(serverLagMs()).toBeCloseTo(1200);
    expect(histogram.resets).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("1200 ms");

    // A minute of quiet periods pushes the stall out; a period under the log mark writes nothing.
    for (let period = 0; period < 6; period++) await stallOf(40);
    expect(serverLagMs()).toBeCloseTo(40);
    expect(warn).toHaveBeenCalledTimes(1);

    await stallOf(250);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
