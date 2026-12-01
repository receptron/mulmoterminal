// @vitest-environment node
//
// When the installed-plugin ledger is read again (#3714): a burst of file events gives one reload after
// a quiet moment, never two at once, and an event during a reload gives exactly one more.
import { describe, it, expect } from "vitest";
import { createReloadScheduler, isLedgerRelevant } from "../../../../server/infra/tools/ledgerReloadScheduler";

/** Timers that fire only when told to, so the order of events is the test's, not the clock's. */
function manualTimers() {
  const pending = new Map<number, () => void>();
  let next = 0;
  return {
    setTimer: (run: () => void) => {
      next += 1;
      pending.set(next, run);
      return next;
    },
    clearTimer: (timer: number) => {
      pending.delete(timer);
    },
    fire: () => {
      const runs = [...pending.values()];
      pending.clear();
      runs.forEach((run) => run());
    },
    count: () => pending.size,
  };
}

function harness() {
  const timers = manualTimers();
  const calls: number[] = [];
  const finishers: (() => void)[] = [];
  const errors: unknown[] = [];
  const scheduler = createReloadScheduler({
    reload: () =>
      new Promise<void>((resolve) => {
        calls.push(calls.length + 1);
        finishers.push(resolve);
      }),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    quietMs: 300,
    onError: (err) => errors.push(err),
  });
  const finish = async () => {
    finishers.shift()?.();
    await Promise.resolve();
    await Promise.resolve();
  };
  return { scheduler, timers, calls, finish, errors };
}

describe("isLedgerRelevant", () => {
  it("reacts to the ledger, a package file, or an event that names no file", () => {
    for (const name of ["plugins.json", "p-1.0.0-0123456789ab.tgz", null]) expect(isLedgerRelevant(name)).toBe(true);
  });
  it("ignores the cache, temporary files and anything else", () => {
    for (const name of [".cache", "plugins.json.tmp-123", ".install-x", "notes.txt", "plugins.json~"]) expect(isLedgerRelevant(name)).toBe(false);
  });
});

describe("createReloadScheduler", () => {
  it("turns a burst of events into one reload after the quiet moment", () => {
    const { scheduler, timers, calls } = harness();
    scheduler.notice("p.tgz");
    scheduler.notice("plugins.json");
    scheduler.notice(null);
    expect(timers.count()).toBe(1);
    expect(calls).toEqual([]);
    timers.fire();
    expect(calls).toEqual([1]);
  });

  it("ignores events about files that cannot change what is offered", () => {
    const { scheduler, timers } = harness();
    scheduler.notice(".cache");
    scheduler.notice("plugins.json.tmp-1");
    expect(timers.count()).toBe(0);
  });

  it("never runs two reloads at once: an event during one asks for exactly one more, after it", async () => {
    const { scheduler, timers, calls, finish } = harness();
    scheduler.notice("plugins.json");
    timers.fire();
    expect(calls).toEqual([1]);
    scheduler.notice("plugins.json");
    timers.fire();
    scheduler.notice("p.tgz");
    timers.fire();
    expect(calls).toEqual([1]);
    await finish();
    expect(timers.count()).toBe(1);
    timers.fire();
    expect(calls).toEqual([1, 2]);
    await finish();
    expect(timers.count()).toBe(0);
  });

  it("keeps going after a reload fails, and reports the failure", async () => {
    const timers = manualTimers();
    const errors: unknown[] = [];
    let attempts = 0;
    const scheduler = createReloadScheduler({
      reload: () => {
        attempts += 1;
        return attempts === 1 ? Promise.reject(new Error("bad ledger")) : Promise.resolve();
      },
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      quietMs: 300,
      onError: (err) => errors.push(err),
    });
    scheduler.notice("plugins.json");
    timers.fire();
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toHaveLength(1);
    scheduler.notice("plugins.json");
    timers.fire();
    expect(attempts).toBe(2);
  });
});
