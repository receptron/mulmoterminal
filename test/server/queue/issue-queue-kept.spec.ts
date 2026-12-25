// @vitest-environment node
// What the issue queue keeps of the issues that nobody is at work on any more (#4308).
import { beforeEach, describe, expect, it } from "vitest";
import { STOPPED_LOOK_INTERVAL_MS } from "../../../server/queue/stopped-looks.js";
import { USER, OTHER, ask, heldAs, looked, newWorld, prOf, removeWorktree, restart, saved, settled, startedBy, world } from "./queue-world.js";

beforeEach(newWorld);

const manyDone = (first: number, queuedAtMs = 0): unknown[] =>
  Array.from({ length: 60 }, (_, index) => ({
    ...{ repo: "o/r", issue: first + index, agent: "claude", from: null, queuedAtMs: queuedAtMs + index, state: "done", beganAtMs: null },
    ...{ title: null, isApproved: false, failedStarts: 0, run: null, held: null, detail: null },
  }));

it("keeps what was done last", async () => {
  world.disk = manyDone(1);
  await settled();
  expect(saved()).toHaveLength(50);
  expect(saved()[0]?.issue).toBe(11);
});

it("keeps one that worked on while many that came later were done, with what its close left", async () => {
  await startedBy(ask(7), USER);
  world.disk = [...saved(), ...manyDone(100, world.now + 1)];
  restart();
  removeWorktree.mockRejectedValueOnce(new Error("it is locked"));
  world.pr = { number: 3, state: "MERGED" };
  await looked();
  await settled();
  expect(saved()).toHaveLength(50);
  expect(saved().find(({ issue }) => issue === 7)).toMatchObject({ state: "done", detail: expect.stringContaining("it is locked") });
  expect(saved().some(({ issue }) => issue === 110)).toBe(false);
});

describe("an issue whose implementer stopped", () => {
  beforeEach(async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await looked();
    expect(heldAs(7)).toBe("session-ended");
    world.now += STOPPED_LOOK_INTERVAL_MS;
  });

  it("stays in the list, with what was left, once it is done after many that came later", async () => {
    world.queue.noteClosed({ ...OTHER, session: "s-7", issue: 7, finished: "ended" }, "Its worktree is left.");
    await world.queue.idle();
    world.disk = [...saved(), ...manyDone(100, world.now + 1)];
    restart();
    world.pr = { number: 3, state: "MERGED" };
    await settled();
    expect(saved()).toHaveLength(50);
    expect(saved().find(({ issue }) => issue === 7)).toMatchObject({ state: "done", detail: expect.stringContaining("Its worktree is left.") });
  });

  it("is not written again while its pull request stays closed", async () => {
    prOf.mockClear();
    world.pr = { number: 3, state: "CLOSED" };
    await settled();
    const written = world.disk;
    world.now += STOPPED_LOOK_INTERVAL_MS;
    await settled();
    expect(prOf).toHaveBeenCalledTimes(2);
    expect(world.disk).toBe(written);
  });
});
