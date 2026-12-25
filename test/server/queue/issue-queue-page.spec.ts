// @vitest-environment node
// What the user presses on the queue's page (#4308), after a restart of the server and while it stops.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isSavedQueue } from "../../../server/queue/queue-rules.js";
import { USER, ask, world, startedBy, saved, stateOf, heldAs, startedIssues, settled, looked, restart, newWorld } from "./queue-world.js";

beforeEach(newWorld);

/** One more than it takes to be held. */
const STARTS_TRIED = 4;

describe("a start the user asks for again", () => {
  it("is tried afresh, and at once, for one the user starts again after it failed for good", async () => {
    world.failure = "disk full";
    await world.queue.add(ask(7), USER);
    for (let pass = 0; pass < STARTS_TRIED; pass += 1) await settled();
    expect(heldAs(7)).toBe("start-failed");
    world.failure = null;
    await world.queue.startHeld(ask(7));
    await vi.waitFor(() => expect(startedIssues()).toEqual([7]));
    await world.queue.idle();
    expect(saved()).toMatchObject([{ state: "running", held: null, detail: null, failedStarts: 0 }]);
  });

  it("is tried as often again before it is held once more", async () => {
    world.failure = "disk full";
    await world.queue.add(ask(7), USER);
    for (let pass = 0; pass < STARTS_TRIED; pass += 1) await settled();
    world.limit = 0;
    await world.queue.startHeld(ask(7));
    await settled();
    world.limit = 1;
    await settled();
    expect([stateOf(7), saved()[0]?.failedStarts]).toEqual(["queued", 1]);
  });
});

describe("an implementer whose first prompt may not have been sent", () => {
  beforeEach(async () => {
    world.sendsSeed = false;
    await startedBy(ask(7), USER);
    await world.queue.idle();
  });
  const doubt = "Look at its cell";

  it("is not shown again once the user has looked, nor after another restart", async () => {
    expect(await world.queue.markSeen(ask(7))).toBe(false); // nothing to look at yet
    restart();
    await looked();
    expect(await world.queue.markSeen(ask(7, "O/R"))).toBe(true);
    expect([await world.queue.markSeen(ask(7)), await world.queue.markSeen(ask(9))]).toEqual([false, false]);
    restart();
    await looked();
    expect(await world.queue.list()).not.toContain(doubt);
    await world.queue.stop();
    expect(await world.queue.markSeen(ask(7))).toBe(false);
  });

  it("is started anew when the user says so, as an issue nobody has worked on", async () => {
    world.running.clear();
    world.disk = saved().map((item) => ({ ...item, state: "starting" }));
    restart();
    await looked();
    expect(heldAs(7)).toBe("server-stopped");
    // For the user to start it, and not to be told that they have seen it.
    expect(await world.queue.markSeen(ask(7))).toBe(false);
    world.limit = 0;
    expect(await world.queue.startHeld(ask(7))).toBe(true);
    expect(isSavedQueue(world.disk)).toBe(true);
    expect(stateOf(7)).toBe("queued");
  });
});

it("changes nothing for what the user presses on the page then", async () => {
  await startedBy(ask(7), USER);
  await world.queue.idle();
  const waiting = saved().map((item) => ({ ...item, issue: 9, state: "queued" as const, beganAtMs: null, run: null }));
  const held = waiting.map((item) => ({ ...item, issue: 8, state: "held" as const, held: "outsider" as const }));
  world.disk = [...saved().map((item) => ({ ...item, detail: "look at it" })), ...held, ...waiting];
  restart();
  await world.queue.notReady();
  expect(saved()).toHaveLength(3);
  await world.queue.stop();
  const before = structuredClone(world.disk);
  const pressed = [world.queue.startHeld(ask(8)), world.queue.takeOut(ask(9)), world.queue.markSeen(ask(7))];
  expect(await Promise.all(pressed)).toEqual([false, false, false]);
  expect(world.disk).toEqual(before);
});
