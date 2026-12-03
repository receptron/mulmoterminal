// @vitest-environment node
import { describe, it, expect } from "vitest";
import { concurrencyLimit } from "../../../../server/infra/async/concurrency-limit.js";
import { seededRandom } from "../../../helpers/seededRandom.js";

/** A run the test finishes by hand. */
function gate<T>(value: T) {
  const handle: { open: () => void } = { open: () => undefined };
  const done = new Promise<T>((resolve) => (handle.open = () => resolve(value)));
  return { run: () => done, open: () => handle.open() };
}
const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

describe("concurrencyLimit", () => {
  it("runs at most the ceiling at once, and the rest in the order they came", async () => {
    const limited = concurrencyLimit(2);
    const started: number[] = [];
    const gates = [0, 1, 2, 3].map((n) => gate(n));
    const results = gates.map((g, n) =>
      limited(() => {
        started.push(n);
        return g.run();
      }),
    );
    await settle();
    expect(started).toEqual([0, 1]);
    gates[1]?.open();
    await settle();
    expect(started).toEqual([0, 1, 2]);
    gates[0]?.open();
    await settle();
    expect(started).toEqual([0, 1, 2, 3]);
    gates[2]?.open();
    gates[3]?.open();
    expect(await Promise.all(results)).toEqual([0, 1, 2, 3]);
  });

  it("frees the slot of a run that throws, and passes the error on", async () => {
    const limited = concurrencyLimit(1);
    await expect(limited(async () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(await limited(async () => "after")).toBe("after");
  });

  it.each([0, -3, Number.NaN, 0.5])("treats a ceiling of %s as one", async (limit) => {
    const limited = concurrencyLimit(limit);
    const started: number[] = [];
    const a = gate("a");
    const first = limited(() => {
      started.push(1);
      return a.run();
    });
    const second = limited(async () => {
      started.push(2);
      return "b";
    });
    await settle();
    expect(started).toEqual([1]);
    a.open();
    expect([await first, await second]).toEqual(["a", "b"]);
  });

  // Generated: runs of random length arriving at random moments never exceed the ceiling, and all finish.
  it("never exceeds the ceiling over generated arrivals and finishes everything", async () => {
    const random = seededRandom(3801);
    const CEILING = 3;
    const RUNS = 60;
    const limited = concurrencyLimit(CEILING);
    const live = { now: 0, most: 0, done: 0 };
    const runs = Array.from({ length: RUNS }, async (_unused, n) => {
      for (let wait = random.below(5); wait > 0; wait--) await Promise.resolve();
      return limited(async () => {
        live.now += 1;
        live.most = Math.max(live.most, live.now);
        for (let work = random.below(8); work > 0; work--) await Promise.resolve();
        live.now -= 1;
        live.done += 1;
        return n;
      });
    });
    expect(await Promise.all(runs)).toEqual(Array.from({ length: RUNS }, (_unused, n) => n));
    expect(live.most).toBe(CEILING);
    expect(live.done).toBe(RUNS);
  });
});
