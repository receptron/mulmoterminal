// @vitest-environment node
// What the user presses on the queue's page (#4308), after a restart of the server and while it stops.
import { PROMPT_DUE_MS } from "../../../server/session/spawn/prompt-due.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isSavedQueue } from "../../../server/queue/queue-rules.js";
import { INSIDE, USER, ask, onPage, world, startedBy, saved, stateOf, heldAs, startedIssues, settled, looked, restart, newWorld } from "./queue-world.js";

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
    await world.queue.startHeld(onPage(7));
    await vi.waitFor(() => expect(startedIssues()).toEqual([7]));
    await world.queue.idle();
    expect(saved()).toMatchObject([{ state: "running", held: null, detail: null, failedStarts: 0 }]);
  });

  it("is tried as often again before it is held once more", async () => {
    world.failure = "disk full";
    await world.queue.add(ask(7), USER);
    for (let pass = 0; pass < STARTS_TRIED; pass += 1) await settled();
    world.limit = 0;
    await world.queue.startHeld(onPage(7));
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
    expect(await world.queue.markSeen(onPage(7))).toBe(false); // nothing to look at yet
    restart();
    await looked();
    expect(await world.queue.markSeen(onPage(7, "O/R"))).toBe(true);
    expect([await world.queue.markSeen(onPage(7)), await world.queue.markSeen(onPage(9))]).toEqual([false, false]);
    restart();
    await looked();
    expect(await world.queue.list()).not.toContain(doubt);
    await world.queue.stop();
    expect(await world.queue.markSeen(onPage(7))).toBe(false);
  });

  it("is neither started from the page nor told to be seen when it was cut short", async () => {
    world.running.clear();
    world.disk = saved().map((item) => ({ ...item, state: "starting", beganAtMs: null, run: null }));
    restart();
    await looked();
    expect(heldAs(7)).toBe("server-stopped");
    expect([await world.queue.markSeen(onPage(7)), await world.queue.startHeld(onPage(7))]).toEqual([false, false]);
  });
});

describe("one whose implementer stopped", () => {
  const stopped = async (): Promise<void> => {
    await startedBy(ask(7), USER);
    await world.queue.idle();
    world.running.clear();
    world.disk = saved().map((item) => ({ ...item, state: "held", held: "session-ended" }));
    restart();
    await looked();
  };

  it("is not started anew from the page, only taken off the list", async () => {
    await stopped();
    expect(await world.queue.startHeld(onPage(7))).toBe(false);
    expect([heldAs(7), startedIssues()]).toEqual(["session-ended", [7]]);
    expect(await world.queue.takeOut(onPage(7))).toBe(true);
    expect(saved()).toEqual([]);
  });

  it("is not taken up with the earlier session, should that run again, while the new one is started", async () => {
    await stopped();
    world.workDelay = new Promise(() => undefined);
    void startedBy(ask(7), USER);
    await vi.waitFor(() => expect(saved()[0]).toMatchObject({ state: "starting", run: null }));
    world.running.add("s-7");
    restart();
    await looked();
    expect([heldAs(7), saved()[0]?.run]).toEqual(["server-stopped", null]);
    world.limit = 0;
    expect(await world.queue.startHeld(onPage(7))).toBe(false);
    expect(isSavedQueue(world.disk)).toBe(true);
  });
});

describe("a start that a stop of the server cut short", () => {
  const cutShort = async (): Promise<void> => {
    world.workDelay = new Promise(() => undefined);
    void startedBy(ask(7), USER);
    await vi.waitFor(() => expect(saved()[0]).toMatchObject({ state: "starting", run: null }));
    restart();
    await looked();
    expect([heldAs(7), saved()[0]?.run]).toEqual(["server-stopped", null]);
    world.workDelay = Promise.resolve();
    world.limit = 0;
  };

  it("keeps the title it was started with, and is not started from the page, however little is known of it", async () => {
    await startedBy(ask(7), USER);
    await world.queue.idle();
    world.running.clear();
    world.disk = saved().map((item) => ({ ...item, state: "starting", beganAtMs: null }));
    restart();
    await looked();
    expect(saved()).toMatchObject([{ held: "server-stopped", title: "Title 7", run: { session: "s-7" } }]);
    expect(await world.queue.startHeld(onPage(7))).toBe(false);
    world.limit = 1;
    await cutShort();
    expect(await world.queue.startHeld(onPage(7))).toBe(false);
  });

  it("does not make a later implementer's work begin with the start that never came to be", async () => {
    await startedBy(ask(7), USER);
    await world.queue.idle();
    world.running.clear();
    world.disk = saved().map((item) => ({ ...item, state: "starting", beganAtMs: null }));
    restart();
    await looked();
    world.now += 1000;
    await startedBy(ask(7), USER);
    await world.queue.idle();
    expect(saved()).toMatchObject([{ state: "running", beganAtMs: world.now }]);
  });

  it("is another card than the one of before, which can no longer take the issue off the list", async () => {
    await cutShort();
    const before = onPage(7);
    world.disk = saved().map((item) => ({ ...item, beganAtMs: 5 }));
    restart();
    await looked();
    expect(await world.queue.takeOut(before)).toBe(false);
    expect(await world.queue.takeOut(onPage(7))).toBe(true);
  });
});

describe("the user's word on an issue that is not as they saw it", () => {
  const byAnOutsider = async (title = "Fix it"): Promise<void> => {
    world.facts.set(7, { ...INSIDE, isFromInside: false, title });
    await world.queue.add(ask(7), USER);
  };

  it("changes nothing once another tab has let it start", async () => {
    world.limit = 0;
    await byAnOutsider();
    const seen = onPage(7);
    expect(await world.queue.startHeld(seen)).toBe(true);
    expect([await world.queue.takeOut(seen), await world.queue.takeOut(onPage(7))]).toEqual([false, false]);
    expect(stateOf(7)).toBe("queued");
  });

  it("changes nothing on another issue put in under that number since", async () => {
    await byAnOutsider();
    const seen = onPage(7);
    await world.queue.drop(ask(7), USER);
    world.now += 1;
    await byAnOutsider("Something else");
    expect([await world.queue.startHeld(seen), await world.queue.takeOut(seen)]).toEqual([false, false]);
    expect(heldAs(7)).toBe("outsider");
  });

  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])("does not stand for the issue where it was moved to, its author from inside there: %s, under another number: %s", async (isFromInside, isRenumbered) => {
    world.limit = 0;
    await byAnOutsider();
    await world.queue.startHeld(onPage(7));
    world.facts.set(7, { ...INSIDE, isFromInside, movedTo: "o/other#70", isRenumbered });
    world.limit = 1;
    await settled();
    expect(startedIssues()).toEqual([]);
    expect(saved()).toMatchObject([{ held: "moved", isApproved: false, detail: expect.stringContaining("o/other#70") }]);
    expect(await world.queue.startHeld(onPage(7))).toBe(false);
  });

  it("does not stand for what the issue is called later, and asks with the new title", async () => {
    world.limit = 0;
    await byAnOutsider();
    await world.queue.startHeld(onPage(7));
    world.facts.set(7, { ...INSIDE, isFromInside: false, title: "Something else" });
    world.limit = 1;
    await settled();
    expect(startedIssues()).toEqual([]);
    expect(saved()[0]).toMatchObject({ held: "outsider", title: "Something else", isApproved: false });
    // An agent reads this reason, and a title from outside is for the user's eyes.
    expect(saved()[0]?.detail).toContain("title was changed");
    expect(await world.queue.list()).not.toMatch(/Fix it|Something else/);
    await world.queue.startHeld(onPage(7));
    await vi.waitFor(() => expect(startedIssues()).toEqual([7]));
  });
});

describe("an implementer that could not be closed", () => {
  const left = "its cell would not close";
  it.each([
    ["keeps the doubt about its first prompt", true],
    ["is still asked about its first prompt after the user has seen that", false],
  ])("%s", async (_what, isTold) => {
    world.sendsSeed = false;
    const entry = await startedBy(ask(7), USER);
    const doubted = async (): Promise<boolean> => {
      world.now += PROMPT_DUE_MS;
      await settled();
      return (await world.queue.list()).includes("Look at its cell");
    };
    if (isTold) expect(await doubted()).toBe(true);
    await world.queue.noteClosed(entry, left);
    expect(await world.queue.list()).toContain(left);
    expect((await world.queue.list()).includes("Look at its cell")).toBe(isTold);
    if (!isTold) expect(await world.queue.markSeen(onPage(7))).toBe(true);
    expect(await doubted()).toBe(true);
  });
});

it("lists what was done in the order it was done, after the rest", async () => {
  world.limit = 0;
  for (const issue of [7, 8, 9]) {
    world.now += 1;
    await world.queue.add(ask(issue), USER);
  }
  world.limit = 1;
  world.facts.set(8, { ...INSIDE, isOpen: false });
  world.running.add("s-7");
  world.failure = "disk full";
  await settled();
  world.facts.set(7, { ...INSIDE, isOpen: false });
  await settled();
  expect((await world.queue.items()).map(({ issue }) => issue)).toEqual([9, 8, 7]);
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
  const pressed = [world.queue.startHeld(onPage(8)), world.queue.takeOut(onPage(9)), world.queue.markSeen(onPage(7))];
  expect(await Promise.all(pressed)).toEqual([false, false, false]);
  expect(world.disk).toEqual(before);
});
