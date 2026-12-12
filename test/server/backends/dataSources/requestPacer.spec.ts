// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createPacer } from "../../../../server/backends/dataSources/requestPacer";

function fakeClock(start = 10_000) {
  const clock = { at: start, slept: [] as number[] };
  return {
    clock,
    now: () => clock.at,
    sleep: async (ms: number) => {
      clock.slept.push(ms);
    },
  };
}

describe("createPacer", () => {
  it("lets the first request go at once", async () => {
    const fake = fakeClock();
    await createPacer(1000, fake)();
    expect(fake.clock.slept).toEqual([]);
  });

  it("queues callers that start together, each an interval after the last", async () => {
    const fake = fakeClock();
    const pace = createPacer(1000, fake);
    await Promise.all([pace(), pace(), pace()]);
    expect(fake.clock.slept).toEqual([1000, 2000]);
  });

  it("waits only for what is left of the interval, and not at all once it has passed", async () => {
    const fake = fakeClock();
    const pace = createPacer(1000, fake);
    await pace();
    fake.clock.at += 400;
    await pace();
    expect(fake.clock.slept).toEqual([600]);
    fake.clock.at += 5000;
    await pace();
    expect(fake.clock.slept).toEqual([600]);
  });

  it("keeps each pacer's turns to itself", async () => {
    const fake = fakeClock();
    await createPacer(1000, fake)();
    await createPacer(1000, fake)();
    expect(fake.clock.slept).toEqual([]);
  });
});
