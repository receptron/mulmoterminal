// @vitest-environment node
// What the issue queue keeps of the issues that nobody is at work on any more (#4308).
import { beforeEach, describe, expect, it } from "vitest";
import { STOPPED_LOOK_INTERVAL_MS } from "../../../server/queue/issue-queue.js";
import { USER, OTHER, ask, heldAs, looked, newWorld, prOf, restart, saved, settled, startedBy, world } from "./queue-world.js";

beforeEach(newWorld);

it("keeps what was done last", async () => {
  world.disk = Array.from({ length: 60 }, (_, index) => ({
    ...{ repo: "o/r", issue: index + 1, agent: "claude", from: null, queuedAtMs: index, state: "done", beganAtMs: null },
    ...{ title: null, isApproved: false, failedStarts: 0, run: null, held: null, detail: null },
  }));
  await settled();
  expect(saved()).toHaveLength(50);
  expect(saved()[0]?.issue).toBe(11);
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
    const later = Array.from({ length: 60 }, (_, index) => ({
      ...saved()[0],
      issue: 100 + index,
      queuedAtMs: world.now + index,
      state: "done",
      held: null,
      run: null,
    }));
    world.disk = [...saved(), ...later];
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
