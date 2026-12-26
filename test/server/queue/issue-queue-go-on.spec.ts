// @vitest-environment node
// The issue queue goes on with work that a stop of the server interrupted (#4308).
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { CLOSE_CELL_FIRST, isSavedQueue, MAX_TIMES_GONE_ON } from "../../../server/queue/queue-rules.js";
import { MAX_FAILED_STARTS } from "../../../common/issueQueue.js";
import { PR_UNREADABLE } from "../../../server/routes/issueSessionWatch.js";
import {
  USER,
  INSIDE,
  ask,
  closedByStarter,
  goOn,
  heldAs,
  looked,
  noLongerSo,
  newWorld,
  onPage,
  prOf,
  removeWorktree,
  restart,
  saved,
  settled,
  startedBy,
  startedIssues,
  stateOf,
  told,
  watched,
  world,
} from "./queue-world.js";

const interrupted = (): void => {
  world.running = new Set([USER, "dispatcher"]);
  restart();
};

beforeEach(async () => {
  newWorld();
  world.running.add("dispatcher");
  await startedBy(ask(7), "dispatcher");
  await world.queue.idle();
});

it("goes on in the same session, worktree and branch, for the session that started it", async () => {
  interrupted();
  await looked();
  expect(goOn.mock.calls.map(([of]) => of)).toMatchObject([
    { repo: "o/r", agent: "claude", clone: "/clone", run: { session: "s-7", worktree: "/wt/7", branch: "issue/7", parent: "dispatcher" } },
  ]);
  expect(goOn.mock.calls[0]?.[1]).toMatch(/was interrupted[^]*o\/r#7[^]*Session dispatcher started you/);
  expect(startedIssues()).toEqual([7]);
  expect(world.sessions.get("s-7")).toMatchObject({ parent: "dispatcher", finished: null });
  expect(saved()).toMatchObject([{ state: "running", run: { session: "s-7", isAssigned: true, timesGoneOn: 1 } }]);
  world.pr = { number: 3, state: "MERGED" };
  await looked();
  expect(stateOf(7)).toBe("done");
  expect(told).toHaveBeenCalledWith("dispatcher", expect.stringContaining("was merged"));
});

it("follows its pull request from before the moment it was last looked at", async () => {
  world.now += 60_000;
  const lookedAtMs = world.now;
  interrupted();
  prOf.mockImplementationOnce(async () => {
    world.now += 5000;
    return null;
  });
  await settled();
  expect(prOf).toHaveBeenLastCalledWith("o/r", "issue/7", lookedAtMs - 60_000);
  expect(saved()[0]?.run?.startedAtMs).toBe(lookedAtMs);
});

it("waits for a place, before what was queued after it, and is started anew by nobody", async () => {
  world.limit = 0;
  interrupted();
  await world.queue.add(ask(8), USER);
  await settled();
  expect(goOn).not.toHaveBeenCalled();
  world.limit = 1;
  expect(await world.starter.start(ask(7), USER)).toContain("the queue goes on with it");
  await settled();
  expect([stateOf(7), stateOf(8), startedIssues()]).toEqual(["running", "queued", [7]]);
});

it("still takes what its session finds in the work, should the user have opened it meanwhile", async () => {
  world.limit = 0;
  interrupted();
  world.facts.set(8, { ...INSIDE, createdAtMs: world.now + 1000 });
  expect(await world.queue.add(ask(8), "s-7")).toContain("is in the queue");
  expect(saved().find(({ issue }) => issue === 8)?.from).toBe("o/r#7");
});

it("asks the user once it was interrupted again and again, whose word starts the count anew", async () => {
  for (let time = 0; time < MAX_TIMES_GONE_ON; time += 1) {
    interrupted();
    await looked();
  }
  expect([stateOf(7), goOn.mock.calls.length]).toEqual(["running", MAX_TIMES_GONE_ON]);
  interrupted();
  await looked();
  await looked();
  expect(told).toHaveBeenLastCalledWith("dispatcher", expect.stringContaining("ended"));
  expect(saved()[0]?.detail).toContain("interrupted again");
  expect([heldAs(7), goOn.mock.calls.length]).toEqual(["session-ended", MAX_TIMES_GONE_ON]);
  await world.queue.startHeld(onPage(7));
  await vi.waitFor(() => expect(saved()[0]).toMatchObject({ state: "running", run: { timesGoneOn: 1 } }));
});

it("is held with its worktree and branch when it cannot go on, and offers it again", async () => {
  goOn.mockRejectedValue(new Error("/wt/7 is not a worktree of /clone"));
  interrupted();
  for (let time = 1; time < MAX_FAILED_STARTS; time += 1) await looked();
  expect(told).not.toHaveBeenCalled();
  for (let time = 0; time < 3; time += 1) await looked();
  // Its starter may wait for nothing else.
  expect(told.mock.calls).toEqual([["dispatcher", expect.stringMatching(/ended before[^]*start the next issue/)]]);
  expect(saved()).toMatchObject([
    { held: "session-ended", detail: expect.stringContaining("not a worktree"), run: { session: "s-7", worktree: "/wt/7", branch: "issue/7" } },
  ]);
  expect(await world.queue.startHeld(onPage(7))).toBe(true);
  for (let time = 0; time < MAX_FAILED_STARTS; time += 1) await looked();
  expect([heldAs(7), told.mock.calls.length]).toEqual(["session-ended", 1]);
  goOn.mockReset().mockResolvedValue(undefined);
  expect(await world.queue.startHeld(onPage(7))).toBe(true);
  await vi.waitFor(() => expect(stateOf(7)).toBe("running"));
});

it("is closed at its starter's word once it could not be gone on with", async () => {
  goOn.mockRejectedValue(new Error("no reviewer"));
  interrupted();
  for (let time = 0; time < MAX_FAILED_STARTS; time += 1) await looked();
  const entry = world.sessions.get("s-7");
  expect(entry).toMatchObject({ finished: "ended", worktree: "/wt/7" });
  if (entry) await closedByStarter(entry);
  expect(removeWorktree).toHaveBeenCalledWith("/wt/7");
  // It was told of that already.
  await world.queue.drop({ repo: "o/r", issue: 7 }, USER);
  expect([saved().length, told.mock.calls.length]).toEqual([0, 1]);
});

it.each([1, MAX_FAILED_STARTS])("tells its starter when the user takes it out of the queue as try %i fails", async (tries) => {
  goOn.mockRejectedValue(new Error("no reviewer"));
  interrupted();
  for (let time = 1; time < tries; time += 1) await looked();
  const takenOut = async (): Promise<void> => {
    // It is refused for as long as the try is under way.
    while (!(await world.queue.drop({ repo: "o/r", issue: 7 }, USER)).includes("out of the queue"));
  };
  let isOut = Promise.resolve();
  goOn.mockImplementationOnce(async () => {
    isOut = takenOut();
    throw new Error("no reviewer");
  });
  await looked();
  await isOut;
  await looked();
  expect(saved()).toEqual([]);
  expect(told.mock.calls).toEqual([["dispatcher", expect.stringMatching(/took it out of the queue[^]*start the next issue/)]]);
});

it.each([true, false])(
  "is not tried once more when the server stopped right after its last try, and says why (GitHub answers later: %s)",
  async (isReadLater) => {
    goOn.mockRejectedValue(new Error("no reviewer"));
    interrupted();
    for (let time = 1; time < MAX_FAILED_STARTS; time += 1) await looked();
    let isStopped = Promise.resolve();
    goOn.mockImplementationOnce(async () => {
      isStopped = world.queue.stop();
      throw new Error("no reviewer");
    });
    await settled();
    await isStopped;
    expect(saved()[0]).toMatchObject({ state: "queued", failedStarts: MAX_FAILED_STARTS });
    expect(told).not.toHaveBeenCalled();
    goOn.mockClear();
    interrupted();
    const open = world.pr;
    world.pr = PR_UNREADABLE;
    await settled();
    world.now += 20 * 60_000;
    if (isReadLater) {
      world.pr = open;
      await looked();
    } else {
      await settled();
      expect(heldAs(7)).toBeNull();
      world.now += 11 * 60_000;
      await settled();
    }
    expect([goOn.mock.calls.length, heldAs(7), told.mock.calls.length]).toEqual([0, "session-ended", 1]);
    expect(saved()[0]?.detail).toContain("no reviewer");
  },
);

it("needs a declared reviewer only when the queue itself had started it", async () => {
  [world.limit, world.refusal] = [2, "o/r declares no reviewer"];
  interrupted();
  world.disk = [
    ...saved(),
    ...saved().map((item) => ({ ...item, issue: 8, run: item.run && { ...item.run, session: "s-8", worktree: "/wt/8", parent: null } })),
  ];
  restart();
  await looked();
  expect(saved()).toMatchObject([
    { issue: 7, state: "running" },
    { issue: 8, state: "queued", detail: expect.stringContaining("declares no reviewer") },
  ]);
});

it.each(["MERGED", "CLOSED"] as const)("tells its starter once when it is taken out while the end of its pull request, %s, is noted", async (state) => {
  interrupted();
  world.pr = { number: 3, state };
  let isOut = Promise.resolve();
  const takenOut = async (): Promise<void> => {
    // Each drop waits behind the one before it, so one of them is always ahead of what is noted next.
    const drops = Array.from({ length: 40 }, () => world.queue.drop({ repo: "o/r", issue: 7 }, USER));
    if (!(await Promise.all(drops)).some((said) => said.includes("out of the queue"))) await takenOut();
  };
  removeWorktree.mockImplementationOnce(async () => {
    isOut = takenOut();
  });
  await settled();
  await isOut;
  expect(told.mock.calls).toEqual([["dispatcher", expect.stringContaining(state === "MERGED" ? "was merged" : "closed without")]]);
});

it("does not tell its starter what that took out itself", async () => {
  world.limit = 0;
  world.users.add("dispatcher");
  interrupted();
  await settled();
  expect(await world.queue.drop({ repo: "o/r", issue: 7 }, "dispatcher")).toContain("out of the queue");
  expect(told).not.toHaveBeenCalled();
});

it.each([
  ["MERGED", { number: 3, state: "MERGED" }],
  ["CLOSED", { number: 3, state: "CLOSED" }],
  ["never read", PR_UNREADABLE],
] as const)("is not told of twice when the user has it go on and its pull request is %s", async (_, pr) => {
  goOn.mockRejectedValue(new Error("no reviewer"));
  interrupted();
  for (let time = 0; time < MAX_FAILED_STARTS; time += 1) await looked();
  expect(told).toHaveBeenCalledTimes(1);
  world.pr = pr;
  expect(await world.queue.startHeld(onPage(7))).toBe(true);
  await settled();
  world.now += 31 * 60_000;
  await settled();
  expect([stateOf(7) === "queued", told.mock.calls.length]).toEqual([false, 1]);
  // Its starter may not have been free for it until now.
  expect(noLongerSo.map((isOver) => isOver())).toEqual([false]);
});

it("no longer says that it was given up once its work goes on after all", async () => {
  goOn.mockRejectedValue(new Error("no reviewer"));
  interrupted();
  for (let time = 0; time < 2 * MAX_FAILED_STARTS; time += 1) {
    if (time === MAX_FAILED_STARTS) await world.queue.startHeld(onPage(7));
    await looked();
  }
  expect(noLongerSo.map((isOver) => isOver())).toEqual([false]);
  goOn.mockReset().mockResolvedValue(undefined);
  await world.queue.startHeld(onPage(7));
  await vi.waitFor(() => expect(stateOf(7)).toBe("running"));
  expect(noLongerSo.map((isOver) => isOver())).toEqual([true]);
});

it("goes on once more when the server stops while it is about to", async () => {
  interrupted();
  goOn.mockImplementationOnce(() => new Promise(() => undefined));
  void world.queue.pass();
  await vi.waitFor(() => expect(saved()[0]).toMatchObject({ state: "starting", run: { session: "s-7", timesGoneOn: 1 } }));
  interrupted();
  await looked();
  expect(saved()).toMatchObject([{ state: "running", run: { session: "s-7", timesGoneOn: 2 } }]);
});

it("is shown to the user when it may not have been told to go on", async () => {
  world.sendsSeed = false;
  interrupted();
  await looked();
  world.now += 300_000;
  await settled();
  expect(await world.queue.list()).toContain("Look at its cell");
});

it.each(["MERGED", "CLOSED"] as const)("settles one whose pull request is %s without a place, and after it was gone on with too often", async (state) => {
  world.limit = 0;
  interrupted();
  world.disk = saved().map((item) => ({ ...item, run: item.run && { ...item.run, timesGoneOn: MAX_TIMES_GONE_ON } }));
  restart();
  world.pr = { number: 3, state };
  await looked();
  await looked();
  expect(told).toHaveBeenCalledWith("dispatcher", expect.stringContaining(state === "MERGED" ? "was merged" : "closed"));
  expect(removeWorktree).toHaveBeenCalledWith("/wt/7");
  expect(goOn).not.toHaveBeenCalled();
});

it("leaves one whose session was opened again before its turn to the user, also while GitHub was asked", async () => {
  interrupted();
  prOf.mockImplementationOnce(async () => {
    world.running.add("s-7");
    return { number: 3, state: "OPEN" };
  });
  await settled();
  expect(saved()[0]).toMatchObject({ held: "session-ended", detail: expect.stringContaining("opened again") });
  expect([goOn.mock.calls.length, world.sessions.size]).toEqual([0, 0]);
  // Its starter may wait for nothing else.
  expect(told.mock.calls).toEqual([["dispatcher", expect.stringMatching(/opened again[^]*PR #3 is open[^]*start the next issue/)]]);
  await world.queue.startHeld(onPage(7));
  await settled();
  expect([heldAs(7), goOn.mock.calls.length, told.mock.calls.length]).toEqual(["session-ended", 0, 1]);
  world.running.delete("s-7");
  await world.queue.startHeld(onPage(7));
  await vi.waitFor(() => expect(stateOf(7)).toBe("running"));
});

it.each([
  ["MERGED", { state: "done", held: null }],
  ["CLOSED", { state: "held", held: "closed-unmerged" }],
] as const)("offers no going on with one that was opened again when its pull request was %s, known then or later", async (state, left) => {
  for (const isKnownThen of [true, false]) {
    interrupted();
    world.pr = isKnownThen ? PR_UNREADABLE : { number: 3, state };
    prOf.mockImplementationOnce(async () => {
      world.running.add("s-7");
      return isKnownThen ? { number: 3, state } : PR_UNREADABLE;
    });
    const before = world.disk;
    await settled();
    await settled();
    expect(saved()[0]).toMatchObject({ ...left, detail: expect.not.stringContaining("close that cell") });
    expect(await world.queue.startHeld(onPage(7))).toBe(false);
    expect([world.running.has("s-7"), removeWorktree.mock.calls.length]).toEqual([true, 0]);
    world.disk = before;
  }
});

it.each(["MERGED", "CLOSED"] as const)("does not go on saying how to have it gone on with once its pull request was %s", async (state) => {
  goOn.mockRejectedValue(new Error(`a shell is left.${CLOSE_CELL_FIRST}`));
  interrupted();
  for (let time = 0; time < MAX_FAILED_STARTS; time += 1) await settled();
  expect(saved()[0]).toMatchObject({ held: "session-ended", detail: expect.stringContaining(CLOSE_CELL_FIRST) });
  world.pr = { number: 3, state };
  world.now += 60 * 60_000;
  await settled();
  expect(saved()[0]).toMatchObject({ held: state === "CLOSED" ? "closed-unmerged" : null, detail: expect.stringMatching(/a shell is left\.$/) });
});

it("waits for GitHub to say what became of its pull request, but not for ever, and tells its starter then", async () => {
  interrupted();
  world.pr = PR_UNREADABLE;
  await settled();
  world.now += 29 * 60_000;
  await settled();
  expect(stateOf(7)).toBe("queued");
  world.now += 60_000;
  await settled();
  expect(saved()[0]).toMatchObject({ held: "session-ended", detail: expect.stringContaining("for a long time") });
  expect(world.starter.running()).toBe(0);
  expect(told).toHaveBeenCalledWith("dispatcher", expect.stringContaining("ended"));
});

it("counts the time without an answer anew once GitHub has answered", async () => {
  world.limit = 0;
  interrupted();
  world.pr = PR_UNREADABLE;
  await settled();
  world.pr = { number: 3, state: "OPEN" };
  await settled();
  expect(saved()[0]?.detail).toBeNull();
  world.now += 60 * 60_000;
  world.pr = PR_UNREADABLE;
  await settled();
  expect(stateOf(7)).toBe("queued");
});

it("takes no place for one that is settled: the next starts in the same pass", async () => {
  interrupted();
  await world.queue.idle();
  prOf.mockImplementation(async (_repo, branch) => (branch === "issue/7" ? { number: 3, state: "MERGED" } : null));
  const taken: number[] = [];
  removeWorktree.mockImplementation(async () => void taken.push(world.starter.running()));
  await world.queue.add(ask(8), USER);
  await settled();
  expect([taken, stateOf(7), stateOf(8)]).toEqual([[0], "done", "running"]);
  expect(told).toHaveBeenCalledWith("dispatcher", expect.stringContaining("was merged"));
});

it.each([
  ["merged", { number: 3, state: "MERGED" }, 0],
  ["given up", { number: 3, state: "OPEN" }, MAX_TIMES_GONE_ON],
] as const)("never closes the session of one that was %s when the user opens it later", async (_what, pr, timesGoneOn) => {
  interrupted();
  world.disk = saved().map((item) => ({ ...item, run: item.run && { ...item.run, timesGoneOn } }));
  restart();
  world.pr = pr;
  await settled();
  world.running.add("s-7");
  world.pr = { number: 3, state: "MERGED" };
  await watched();
  await watched();
  expect(world.running.has("s-7")).toBe(true);
});

it("goes on with its settling when the server stops in the middle of it", async () => {
  interrupted();
  world.pr = { number: 3, state: "MERGED" };
  removeWorktree.mockImplementationOnce(() => new Promise(() => undefined));
  void world.queue.pass();
  await vi.waitFor(() => expect(removeWorktree).toHaveBeenCalled());
  expect(await world.queue.drop(ask(7), USER)).not.toContain("out of the queue");
  expect(stateOf(7)).toBe("queued");
  world.closing.clear();
  interrupted();
  await settled();
  expect(stateOf(7)).toBe("done");
});

it.each([false, true])("keeps the worktree for the work of a later implementer that is to go on in it, by another name for it: %s", async (isLinked) => {
  world.running.delete("s-7");
  await watched();
  await world.queue.idle();
  const first = world.sessions.get("s-7");
  await startedBy(ask(7), USER);
  world.running.delete("s-7-again");
  await watched();
  await world.queue.idle();
  world.limit = 0;
  await world.queue.startHeld(onPage(7));
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "queue-worktree-")));
  symlinkSync(dir, `${dir}-link`, "junction");
  onTestFinished(() => [`${dir}-link`, dir].forEach((made) => rmSync(made, { recursive: true, force: true })));
  if (isLinked) {
    world.disk = saved().map((item) => ({ ...item, run: item.run && { ...item.run, worktree: dir } }));
    restart();
    await settled();
  }
  if (first) await closedByStarter(isLinked ? { ...first, worktree: `${dir}-link` } : first);
  expect(first).toBeDefined();
  expect(removeWorktree).not.toHaveBeenCalled();
});

it("does not settle a merged one while its last implementer is being closed", async () => {
  interrupted();
  world.pr = { number: 3, state: "MERGED" };
  world.closing.set("o/r#7", Promise.resolve());
  await settled();
  expect([stateOf(7), world.sessions.size]).toEqual(["queued", 0]);
});

it("can still be read after a direct start of one that had failed too often is cut short", async () => {
  await world.queue.idle();
  world.running.delete("s-7");
  world.disk = saved().map((item) => ({ ...item, state: "starting", failedStarts: MAX_FAILED_STARTS }));
  world.limit = 0;
  restart();
  await settled();
  expect(isSavedQueue(world.disk)).toBe(true);
  expect(stateOf(7)).toBe("queued");
});

it("waits until the close of its last implementer is over", async () => {
  interrupted();
  world.closing.set("o/r#7", Promise.resolve());
  await settled();
  expect([stateOf(7), goOn.mock.calls.length]).toEqual(["queued", 0]);
  world.closing.clear();
  await settled();
  expect(stateOf(7)).toBe("running");
});

it("knows the session in which it is about to go on, until it has", async () => {
  world.limit = 0;
  expect(await world.queue.goesOnIn("s-7")).toBe(false);
  interrupted();
  await settled();
  expect(await world.queue.goesOnIn("s-7")).toBe(true);
  world.limit = 1;
  goOn.mockImplementationOnce(() => new Promise(() => undefined));
  void world.queue.pass();
  await vi.waitFor(() => expect(stateOf(7)).toBe("starting"));
  expect(await world.queue.goesOnIn("s-7")).toBe(true);
});

it("may come back in a session until it is known that it runs, or has gone on, or is held", async () => {
  expect(await world.queue.mayComeBack("s-7")).toBe(false);
  world.canLook = false;
  interrupted();
  await settled();
  expect([await world.queue.mayComeBack("s-7"), await world.queue.mayComeBack("s-8")]).toEqual([true, false]);
  [world.canLook, world.limit] = [true, 0];
  await settled();
  expect(await world.queue.mayComeBack("s-7")).toBe(true);
  world.limit = 1;
  await settled();
  expect([stateOf(7), await world.queue.mayComeBack("s-7")]).toEqual(["running", false]);
});

it("is another card each time it stopped", async () => {
  const stopped = async (): Promise<void> => {
    world.running.delete("s-7");
    await watched();
    await world.queue.idle();
  };
  await stopped();
  const first = onPage(7);
  world.now += 1000;
  await world.queue.startHeld(first);
  await vi.waitFor(() => expect(stateOf(7)).toBe("running"));
  await stopped();
  expect(heldAs(7)).toBe("session-ended");
  expect(await world.queue.takeOut(first)).toBe(false);
});
