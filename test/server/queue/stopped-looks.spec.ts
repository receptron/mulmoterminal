// @vitest-environment node
// How often, and how many at once, GitHub is asked about the issues whose implementer stopped (#4308).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { issueKey, type QueuedIssue } from "../../../common/issueQueue.js";
import { createStoppedLooks, MAX_LOOKS_A_PASS, STOPPED_LOOK_INTERVAL_MS } from "../../../server/queue/stopped-looks.js";
import { USER, ask, heldAs, looked, newWorld, prOf, restart, saved, settled, startedBy, startedIssues, stateOf, world } from "./queue-world.js";

const stoppedOne = (issue: number, change: Partial<QueuedIssue> = {}): QueuedIssue => ({
  ...{ repo: "o/r", issue, agent: "claude", from: null, queuedAtMs: issue, state: "held", beganAtMs: 1, title: null },
  ...{ isApproved: false, failedStarts: 0, run: null, held: "session-ended", detail: null },
  ...change,
});
const byKey = (items: QueuedIssue[]): Map<string, QueuedIssue> => new Map(items.map((item) => [issueKey(item), item]));
const numbers = (items: QueuedIssue[]): number[] => items.map(({ issue }) => issue);

describe("which stopped ones are looked at", () => {
  let nowMs = 0;
  beforeEach(() => {
    nowMs = 1_000_000;
  });

  it("takes each in its turn, a few in one pass, and none again before its time", () => {
    const looks = createStoppedLooks(() => nowMs);
    const items = byKey(Array.from({ length: MAX_LOOKS_A_PASS * 2 + 1 }, (_, index) => stoppedOne(index + 1)));
    const passes = Array.from({ length: 4 }, () => {
      nowMs += 1000;
      return numbers(looks(items));
    });
    expect(passes.map((pass) => pass.length)).toEqual([MAX_LOOKS_A_PASS, MAX_LOOKS_A_PASS, 1, 0]);
    expect(new Set(passes.flat()).size).toBe(items.size);
    nowMs += STOPPED_LOOK_INTERVAL_MS;
    expect(numbers(looks(items))).toEqual(passes[0]);
  });

  it("takes one that waited longer before one that was looked at later, wherever they stand", () => {
    const looks = createStoppedLooks(() => nowMs);
    const [first, second] = [stoppedOne(1), stoppedOne(2)];
    looks(byKey([second]));
    nowMs += 1000;
    looks(byKey([first, second]));
    nowMs += STOPPED_LOOK_INTERVAL_MS;
    expect(numbers(looks(byKey([first, second])))).toEqual([2, 1]);
  });

  it("looks at those whose session ended or whose pull request was closed, and at no other", () => {
    const looks = createStoppedLooks(() => nowMs);
    const items = [
      stoppedOne(1),
      stoppedOne(2, { held: "closed-unmerged" }),
      stoppedOne(3, { held: "outsider" }),
      stoppedOne(4, { state: "queued", held: null }),
    ];
    expect(numbers(looks(byKey(items)))).toEqual([1, 2]);
  });
});

describe("a queue with many stopped ones", () => {
  beforeEach(newWorld);

  it("starts what waits without waiting for GitHub about them, and asks about a few at once", async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await looked();
    expect(heldAs(7)).toBe("session-ended");
    const [held] = saved();
    world.disk = Array.from({ length: 30 }, (_, index) => ({ ...held, issue: 100 + index, run: { ...held?.run, session: `gone-${index}` } }));
    restart();
    prOf.mockClear();
    const answers: (() => void)[] = [];
    prOf.mockImplementation(() => new Promise((resolve) => answers.push(() => resolve(null))));
    // Which passes over the queue at once.
    await world.queue.add(ask(8), USER);
    await vi.waitFor(() => expect(answers.length).toBeGreaterThan(0));
    expect(startedIssues()).toContain(8);
    expect(answers.length).toBeLessThanOrEqual(4);
    const answerAll = (): void => answers.splice(0).forEach((answer) => answer());
    await vi.waitFor(() => {
      answerAll();
      expect(prOf).toHaveBeenCalledTimes(MAX_LOOKS_A_PASS);
    });
    answerAll();
    prOf.mockImplementation(async () => world.pr);
    await settled();
  });
});

describe("while GitHub takes long to answer", () => {
  beforeEach(newWorld);

  it("still saves, in a server that stops, what could not be saved before", async () => {
    world.limit = 2;
    await startedBy(ask(7), USER);
    const other = await startedBy(ask(8), USER);
    world.running.delete("s-7");
    await looked();
    world.now += STOPPED_LOOK_INTERVAL_MS;
    prOf.mockClear();
    let answer = (): void => {};
    world.prDelay = new Promise((resolve) => (answer = resolve));
    const pass = world.queue.pass();
    await vi.waitFor(() => expect(prOf).toHaveBeenCalled());
    world.isSavable = false;
    await world.queue.noteClosed({ ...other, finished: "merged" }, null);
    expect(stateOf(8)).toBe("running");
    world.isSavable = true;
    const stopping = world.queue.stop();
    await vi.waitFor(() => expect(stateOf(8)).toBe("done"));
    answer();
    await Promise.all([pass, stopping]);
  });
});

it("asks about a stopped one from the start of its last implementer, not of the first, nor since it was queued", async () => {
  newWorld();
  world.limit = 0;
  await world.queue.add(ask(7), USER);
  await settled();
  const startAgain = async (): Promise<number> => {
    world.now += 60_000;
    world.limit = 1;
    const { startedAtMs, session } = await startedBy(ask(7), USER);
    world.running.delete(session);
    await looked();
    expect(heldAs(7)).toBe("session-ended");
    return startedAtMs;
  };
  const first = await startAgain();
  const second = await startAgain();
  expect(second).toBeGreaterThan(first);
  prOf.mockClear();
  world.now += STOPPED_LOOK_INTERVAL_MS;
  await settled();
  expect(prOf.mock.calls).toEqual([["o/r", "issue/7", second]]);
});
