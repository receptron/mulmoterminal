// @vitest-environment node
import { afterEach, describe, it, expect, vi } from "vitest";
import { createQuietWatch } from "../../../../server/session/activity/quiet-watch";
import { QUIET_AFTER_MINUTES } from "../../../../common/quietFrame";

const LIMIT_MS = QUIET_AFTER_MINUTES * 60_000;

function harness() {
  const clock = { nowMs: 0 };
  const live = new Map<string, object | null>([["a", {}]]);
  const published: [string, boolean][] = [];
  const facts = { running: true, unopened: false };
  const watch = createQuietWatch({
    liveSessions: () => live,
    runsUnopened: () => facts.unopened,
    isRunning: () => facts.running,
    publish: (id, quiet) => published.push([id, quiet]),
    now: () => clock.nowMs,
  });
  const tickAt = (nowMs: number) => {
    clock.nowMs = nowMs;
    watch.tick();
    return published.at(-1)?.[1];
  };
  return { watch, clock, live, facts, published, tickAt };
}

describe("quiet watch", () => {
  it("calls a session quiet from the limit on, not before", () => {
    const h = harness();
    h.watch.note("a");
    expect(h.tickAt(LIMIT_MS - 1)).toBe(false);
    expect(h.tickAt(LIMIT_MS)).toBe(true);
  });

  it("counts from the last report, and takes the mark back the moment one arrives", () => {
    const h = harness();
    h.watch.note("a");
    h.clock.nowMs = LIMIT_MS / 2;
    h.watch.note("a");
    expect(h.tickAt(LIMIT_MS)).toBe(false);
    expect(h.tickAt(LIMIT_MS * 2)).toBe(true);
    h.watch.note("a");
    expect(h.published.at(-1)).toEqual(["a", false]);
  });

  it("counts from when a report heard of late was made, unless a later one is known", () => {
    const h = harness();
    h.watch.note("a");
    h.clock.nowMs = LIMIT_MS;
    h.watch.note("a", 1000);
    expect(h.tickAt(LIMIT_MS * 2 - 1001)).toBe(false);
    expect(h.tickAt(LIMIT_MS * 2 - 1000)).toBe(true);
    h.watch.note("a");
    h.watch.note("a", LIMIT_MS);
    expect(h.published.at(-1)).toEqual(["a", false]);
  });

  it("starts at now for a session it did not know, however old its report", () => {
    const h = harness();
    h.watch.note("a", LIMIT_MS * 3);
    expect(h.tickAt(LIMIT_MS - 1)).toBe(false);
  });

  it("counts a session it has never heard from since it first saw it", () => {
    const h = harness();
    expect(h.tickAt(LIMIT_MS * 5)).toBe(false);
    expect(h.tickAt(LIMIT_MS * 6)).toBe(true);
  });

  it("says each change once, and again to a new browser", () => {
    const h = harness();
    h.tickAt(0);
    h.tickAt(1000);
    h.tickAt(LIMIT_MS);
    h.tickAt(LIMIT_MS + 1000);
    expect(h.published).toEqual([
      ["a", false],
      ["a", true],
    ]);
    h.live.set("a", {});
    h.tickAt(LIMIT_MS + 2000);
    expect(h.published).toHaveLength(3);
    expect(h.published.at(-1)).toEqual(["a", true]);
  });

  it("goes on counting while no browser is attached", () => {
    const h = harness();
    const socket = {};
    h.watch.note("a");
    h.live.set("a", null);
    h.tickAt(LIMIT_MS);
    expect(h.published).toEqual([["a", false]]);
    h.live.set("a", socket);
    expect(h.tickAt(LIMIT_MS + 1000)).toBe(true);
    h.live.set("a", null);
    h.tickAt(LIMIT_MS + 2000);
    h.live.set("a", socket);
    h.tickAt(LIMIT_MS + 3000);
    expect(h.published).toHaveLength(3);
  });

  it("frees an ended session, and starts it over under the same id", () => {
    const h = harness();
    h.tickAt(0);
    h.live.clear();
    h.tickAt(LIMIT_MS);
    expect(h.watch.trackedSessionCount()).toBe(0);
    h.live.set("a", {});
    expect(h.tickAt(LIMIT_MS + 1000)).toBe(false);
  });

  it("never calls a session quiet that is not running, and goes on counting for when it is", () => {
    const h = harness();
    h.watch.note("a");
    h.facts.running = false;
    expect(h.tickAt(LIMIT_MS)).toBe(false);
    h.facts.running = true;
    expect(h.tickAt(LIMIT_MS + 1000)).toBe(true);
    h.facts.running = false;
    expect(h.tickAt(LIMIT_MS + 2000)).toBe(false);
  });

  it("keeps counting for one that lost its terminal and runs on in tmux", () => {
    const h = harness();
    const socket = {};
    h.watch.note("a");
    h.live.delete("a");
    h.facts.unopened = true;
    h.tickAt(LIMIT_MS / 2);
    h.live.set("a", socket);
    h.facts.unopened = false;
    expect(h.tickAt(LIMIT_MS)).toBe(true);
  });
});

describe("the quiet watch's clock", () => {
  afterEach(() => vi.useRealTimers());

  it("looks by itself between start and stop, and does not follow the wall clock", () => {
    vi.useFakeTimers();
    const publish = vi.fn();
    const socket = {};
    const watch = createQuietWatch({ liveSessions: () => new Map([["a", socket]]), runsUnopened: () => false, isRunning: () => true, publish });
    watch.start();
    vi.advanceTimersByTime(LIMIT_MS);
    vi.setSystemTime(0);
    vi.advanceTimersByTime(10_000);
    expect(publish.mock.calls).toEqual([
      ["a", false],
      ["a", true],
    ]);
    watch.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
