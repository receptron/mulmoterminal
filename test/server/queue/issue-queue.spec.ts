// @vitest-environment node
// The issue queue (#4308): what must not happen is an issue started that nobody asked for, one started twice, one lost
// over a restart, or more implementers than the limit.
import { NO_SUCH_ISSUE } from "../../../server/git/issue-facts.js";
import type { IssueSessionEnd } from "../../../server/routes/issueSessions.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  USER,
  NOW,
  INSIDE,
  OTHER,
  ask,
  onPage,
  world,
  spawn,
  watched,
  startedBy,
  saved,
  stateOf,
  heldAs,
  startedIssues,
  settled,
  looked,
  restart,
  newWorld,
  removeWorktree,
} from "./queue-world.js";

beforeEach(newWorld);

describe("what enters", () => {
  it("starts what the user asks for, up to the limit, and the next one once a place is free", async () => {
    expect(await world.queue.add(ask(7), USER)).toContain("is in the queue");
    world.now += 1;
    await world.queue.add(ask(8), USER);
    await settled();
    expect(saved().map(({ title }) => title)).toEqual(["Title 7", "Fix it"]);
    expect(startedIssues()).toEqual([7]);
    expect(world.sessions.get("s-7")?.parent).toBeNull();
    expect([stateOf(7), stateOf(8)]).toEqual(["running", "queued"]);
    world.pr = { number: 3, state: "MERGED" };
    await watched();
    world.pr = null;
    await settled();
    expect(startedIssues()).toEqual([7, 8]);
    expect(stateOf(7)).toBe("done");
  });

  it.each([
    ["GitHub does not say what it is", null, "did not say"],
    ["it is a pull request", { ...INSIDE, isPullRequest: true }, "pull request"],
    ["it is closed", { ...INSIDE, isOpen: false }, "closed"],
  ])("takes nothing when %s", async (_what, known, said) => {
    world.facts.set(7, known);
    expect(await world.queue.add(ask(7), USER)).toContain(said);
    expect(await world.queue.list()).toContain("empty");
  });

  it("takes nothing for a repository whose implementer could not get to a merge", async () => {
    expect(await world.queue.add(ask(7, "o/none"), USER)).toContain("no clone");
    expect(await world.queue.list()).toContain("empty");
  });

  it("holds one written by somebody outside, whoever asks, and does not start it", async () => {
    world.facts.set(7, { ...INSIDE, isFromInside: false });
    expect(await world.queue.add(ask(7), USER)).toContain("held for the user");
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(heldAs(7)).toBe("outsider");
    expect(await world.queue.add(ask(7), USER)).toContain("held for the user");
    expect(heldAs(7)).toBe("outsider");
  });

  it("takes from an implementer only what was written after its work began, with where it came from", async () => {
    await world.queue.add(ask(7), USER);
    await settled();
    world.facts.set(8, { ...INSIDE, createdAtMs: NOW - 1 });
    expect(await world.queue.add(ask(8), "s-7")).toContain("older than your work");
    world.facts.set(9, { ...INSIDE, createdAtMs: NOW });
    expect(await world.queue.add(ask(9), "s-7")).toContain("is in the queue");
    await world.queue.idle();
    expect(saved().map(({ issue, from }) => [issue, from])).toEqual([
      [7, null],
      [9, "o/r#7"],
    ]);
  });

  it("counts from when the work on it first began, also when its implementer was started again", async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await looked();
    world.now += 5000;
    await startedBy(ask(7), USER);
    world.facts.set(8, { ...INSIDE, createdAtMs: NOW + 1000 });
    expect(await world.queue.add(ask(8), "s-7-again")).toContain("is in the queue");
  });

  it("counts an issue written within the second the work began in, since GitHub tells no more", async () => {
    world.now = NOW + 900;
    await startedBy(ask(7), USER);
    world.facts.set(8, { ...INSIDE, createdAtMs: NOW });
    expect(await world.queue.add(ask(8), "s-7")).toContain("is in the queue");
  });

  it("takes nothing from a session whose issue is held, though the user goes on in it", async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await looked();
    world.running.add("s-7");
    world.facts.set(8, { ...INSIDE, createdAtMs: NOW + 1000 });
    expect(await world.queue.add(ask(8), "s-7")).toContain("Only a terminal the user opened");
  });

  it.each<[string, () => Promise<unknown>]>([
    ["whose pull request was closed", async () => ((world.pr = { number: 3, state: "CLOSED" }), await watched())],
    ["whose pull request was merged", async () => ((world.pr = { number: 3, state: "MERGED" }), await watched())],
  ])("takes nothing as the user's word from an implementer %s", async (_what, given) => {
    await startedBy(ask(7), USER);
    await given();
    expect(await world.queue.add(ask(8), "s-7")).toContain("Only a terminal the user opened");
    expect(await world.queue.drop(ask(7), "s-7")).toContain("Only a terminal the user opened");
  });

  it("takes nothing from a session nobody noted as the user's, such as a reviewer", async () => {
    expect(await world.queue.add(ask(7), "reviewer")).toContain("Only a terminal the user opened");
    expect(await world.queue.list()).toContain("empty");
  });

  it("says when it could not be saved, and keeps nothing", async () => {
    world.isSavable = false;
    await expect(world.queue.add(ask(7), USER)).rejects.toThrow("no space");
    world.isSavable = true;
    expect(await world.queue.list()).toContain("empty");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("knows a repository in whatever case it is written", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    expect(await world.queue.add(ask(7, "O/R"), USER)).toContain("already");
  });
});

describe("a start", () => {
  const failedTwice = async (): Promise<void> => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    [world.limit, world.failure] = [1, "no worktree could be cut"];
    await settled();
    await settled();
    expect(saved()[0]).toMatchObject({ state: "queued", failedStarts: 2 });
  };

  it("that failed twice is tried a third time", async () => {
    await failedTwice();
    world.failure = null;
    await settled();
    expect([stateOf(7), startedIssues()]).toEqual(["running", [7]]);
  });

  it("is tried three times, then left to the user with the reason", async () => {
    await failedTwice();
    await settled();
    expect(saved()[0]).toMatchObject({ state: "held", failedStarts: 3 });
    world.failure = null;
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(heldAs(7)).toBe("start-failed");
    expect(await world.queue.list()).toContain("no worktree could be cut");
  });

  it("waits while GitHub does not answer, without counting as failed, and lets the next one go first", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    world.now += 1;
    await world.queue.add(ask(8), USER);
    await settled();
    [world.limit, world.facts] = [1, new Map([[8, INSIDE]])];
    await settled();
    expect(startedIssues()).toEqual([8]);
    expect(stateOf(7)).toBe("queued");
    expect(await world.queue.list()).toContain("#7 queued: GitHub did not say what it is by now");
    world.limit = 2;
    for (let pass = 0; pass < 4; pass += 1) await settled();
    expect(saved()[0]).toMatchObject({ issue: 7, state: "queued", failedStarts: 0 });
    world.facts.set(7, INSIDE);
    await settled();
    expect(startedIssues()).toEqual([8, 7]);
  });

  it("is given up after a while for one that GitHub says is not there, and the next one is started", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    world.now += 1;
    await world.queue.add(ask(8), USER);
    await settled();
    world.limit = 1;
    world.facts.set(7, NO_SUCH_ISSUE);
    await settled();
    expect([stateOf(7), startedIssues()]).toEqual(["queued", [8]]);
    world.limit = 2;
    await settled();
    await settled();
    expect(heldAs(7)).toBe("start-failed");
    expect(await world.queue.list()).toContain("GitHub shows no o/r#7");
    expect(await world.queue.add(ask(9), USER)).toContain("in the queue");
    world.facts.set(9, NO_SUCH_ISSUE);
    expect(await world.starter.start(ask(9), "helper")).toContain("GitHub shows no o/r#9");
  });

  it("is not made for one closed since, or for one that is worked on already", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await world.queue.add(ask(8), USER);
    await settled();
    world.facts.set(7, { ...INSIDE, isOpen: false });
    world.facts.set(8, INSIDE);
    world.limit = 1;
    await startedBy(ask(8), USER);
    spawn.mockClear();
    world.limit = 5;
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect([stateOf(7), stateOf(8)]).toEqual(["done", "running"]);
    world.facts.set(9, INSIDE);
    await world.queue.add(ask(9), USER);
    await settled();
    expect(startedIssues()).toEqual([9]);
  });

  it("waits while the implementer before it is closed, which may fail", async () => {
    await startedBy(ask(7), USER);
    world.leaving.set(Symbol("s-7"), "o/r#7");
    world.sessions.delete("s-7");
    await world.queue.add(ask(8), USER);
    await settled();
    expect(stateOf(8)).toBe("queued");
    world.leaving.clear();
    await settled();
    expect(stateOf(8)).toBe("running");
  });

  it("is made at once for one that was just added, without waiting for the next pass", async () => {
    await world.queue.add(ask(7), USER);
    await vi.waitFor(() => expect(startedIssues()).toEqual([7]));
  });

  it("gives its turn back, without counting as failed, when its place was taken while its issue was read", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    world.limit = 1;
    world.facts.get = () => {
      world.sessions.set("other", { ...OTHER });
      world.running.add("other");
      return INSIDE;
    };
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(saved()[0]).toMatchObject({ state: "queued", failedStarts: 0, detail: null });
  });

  it("says why when it could not even be saved, and is made once it can", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    [world.limit, world.isSavable] = [1, false];
    await settled();
    expect(await world.queue.list()).toContain("no space");
    expect(spawn).not.toHaveBeenCalled();
    world.isSavable = true;
    await settled();
    expect(await world.queue.list()).toBe("- o/r#7 running in session s-7");
  });

  it("does not ask GitHub about what waits while no place is free", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    const asked = vi.spyOn(world.facts, "get");
    await settled();
    expect(asked).not.toHaveBeenCalled();
  });

  it("is saved before it is made, and is not made when it cannot be saved", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    [world.limit, world.isSavable] = [1, false];
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    world.isSavable = true;
    spawn.mockImplementationOnce(async (agent) => {
      expect(stateOf(7)).toBe("starting");
      return { sessionId: "s-7", agent, seedRuns: true };
    });
    await settled();
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(stateOf(7)).toBe("running");
  });

  it("is not made when its session cannot be written down, though the claim was", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    [world.limit, world.isRunSavable] = [2, false];
    await settled();
    expect(saved()).toMatchObject([{ state: "queued", failedStarts: 1, run: null }]);
    expect(await world.starter.start(ask(8), USER)).toContain("no space");
    expect(saved()).toHaveLength(1);
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each<[string, () => unknown, string, string]>([
    ["is somebody outside's now", () => world.facts.set(7, { ...INSIDE, isFromInside: false }), "held", "outsider"],
    ["is a pull request", () => world.facts.set(7, { ...INSIDE, isPullRequest: true }), "held", "start-failed"],
  ])("is not made for one that %s", async (_what, given, state, held) => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    given();
    world.limit = 1;
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect([stateOf(7), heldAs(7)]).toEqual([state, held]);
  });

  it("is made for one the user let start though somebody outside wrote it, also after a restart", async () => {
    world.facts.set(7, { ...INSIDE, isFromInside: false });
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    expect(await world.queue.startHeld(onPage(7, "O/R"))).toBe(true);
    expect(await world.queue.startHeld(onPage(7))).toBe(false);
    await settled();
    world.limit = 1;
    restart();
    await settled();
    expect(startedIssues()).toEqual([7]);
    expect(await world.queue.items()).toMatchObject([{ issue: 7, title: "Title 7", state: "running" }]);
  });

  it("is saved with the title of the issue, also when a session made it", async () => {
    await world.starter.start(ask(7), USER);
    await world.queue.idle();
    expect(saved()[0]?.title).toBe("Title 7");
  });

  it("needs the user's word again once that work is done and the issue is open again", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    world.disk = saved().map((item) => ({ ...item, isApproved: true }));
    world.facts.set(7, { ...INSIDE, isFromInside: false });
    world.limit = 1;
    restart();
    await settled();
    world.pr = { number: 3, state: "MERGED" };
    await watched();
    expect(stateOf(7)).toBe("done");
    spawn.mockClear();
    expect(await world.starter.start(ask(7), "helper")).toContain("o/r#7");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("is not made once its repository lost what an implementer needs, and says why", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    [world.limit, world.refusal] = [1, "o/r declares no reviewer"];
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(saved()[0]).toMatchObject({ failedStarts: 1, detail: "o/r declares no reviewer" });
  });

  it("asked for while the server stops is not made, and the one under way is saved first", async () => {
    world.limit = 5;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    spawn.mockImplementationOnce(async (agent) => {
      await gate;
      return { sessionId: "s-7", agent, seedRuns: true };
    });
    await world.queue.add(ask(7), USER);
    world.now += 1;
    await world.queue.add(ask(8), USER);
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(1));
    const asked = vi.spyOn(world.facts, "get");
    const stopped = world.queue.stop();
    release();
    await stopped;
    expect([stateOf(7), stateOf(8)]).toEqual(["running", "queued"]);
    expect(asked).not.toHaveBeenCalled();
    expect(await world.starter.start(ask(9), USER)).toContain("stopping");
  });

  it("by startIssueSession that is under way is saved before the server stops", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    spawn.mockImplementationOnce(async (agent) => {
      await gate;
      return { sessionId: "s-7", agent, seedRuns: true };
    });
    const start = world.starter.start(ask(7), USER);
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled());
    let isStopped = false;
    const stopped = world.queue.stop().then(() => (isStopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isStopped).toBe(false);
    release();
    await Promise.all([start, stopped]);
    expect(stateOf(7)).toBe("running");
  });

  it("that waited for GitHub while the server stopped is not made", async () => {
    let answer: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (answer = resolve));
    world.facts.get = () => INSIDE;
    world.users.has = () => {
      void world.queue.stop();
      answer();
      return true;
    };
    const start = world.starter.start(ask(7), USER);
    await gate;
    expect(await start).toContain("stopping");
    expect(spawn).not.toHaveBeenCalled();
  });

  it("is not made while nothing says which sessions run", async () => {
    world.canLook = false;
    await world.queue.add(ask(7), USER);
    await settled();
    expect(spawn).not.toHaveBeenCalled();
  });
});

describe("the list", () => {
  it("says for each what it is at, where it came from and why it stands", async () => {
    world.limit = 1;
    await startedBy(ask(7), USER);
    world.facts.set(8, { ...INSIDE, createdAtMs: NOW });
    world.now += 1;
    await world.queue.add(ask(8), "s-7");
    expect((await world.queue.list()).split("\n")).toEqual(["- o/r#7 running in session s-7", "- o/r#8 queued, found in the work on o/r#7"]);
    [world.limit, world.refusal] = [2, "no reviewer declared"];
    await settled();
    expect(await world.queue.list()).toContain("o/r#8 queued, found in the work on o/r#7; its last start failed: no reviewer declared");
    world.facts.set(8, { ...INSIDE, isOpen: false });
    await settled();
    expect(await world.queue.list()).toContain("o/r#8 done, found in the work on o/r#7: it was closed before it was started.");
  });

  it("says what of an implementer could not be cleaned up", async () => {
    const entry = await startedBy(ask(7), USER);
    const left = "Kept its worktree /wt/7: it has uncommitted changes.";
    world.queue.noteClosed({ ...entry, finished: "merged" }, left);
    world.queue.noteClosed({ ...entry, finished: "merged", session: "an earlier one" }, "nothing of this one");
    expect(await world.queue.list()).toBe(`- o/r#7 done: ${left}`);
    restart();
    await settled();
    expect(await world.queue.list()).toBe(`- o/r#7 done: ${left}`);
    world.queue.noteClosed({ ...entry, finished: "merged" }, null);
    expect(await world.queue.list()).toBe("- o/r#7 done");
  });

  it("says what is left of one its starter closed before the pull request ended", async () => {
    const entry = await startedBy(ask(7), USER);
    world.queue.noteClosed({ ...entry, finished: "ended" }, "Kept its worktree /wt/7: it has uncommitted changes.");
    await settled();
    expect(heldAs(7)).toBe("session-ended");
    expect(await world.queue.list()).toContain("uncommitted changes");
  });

  it("goes by how the implementer stood when its close was over, whatever is tried with it next", async () => {
    const entry = { ...(await startedBy(ask(7), USER)), finished: null as IssueSessionEnd | null };
    world.queue.noteClosed(entry, "Could not close it.");
    entry.finished = "ended";
    await settled();
    expect(stateOf(7)).toBe("running");
  });

  it("is not changed by a session that ends or is closed after its issue was settled", async () => {
    const entry = await startedBy(ask(7), USER);
    world.queue.noteClosed({ ...entry, finished: "closed" }, null);
    world.queue.noteEnded(entry);
    world.queue.noteClosed({ ...entry, finished: "ended" }, null);
    await settled();
    expect(heldAs(7)).toBe("closed-unmerged");
  });

  it("still names what a close left behind once the session has ended by itself, and no more once that is closed", async () => {
    const entry = await startedBy(ask(7), USER);
    world.queue.noteClosed(entry, "Reviewer r-1 is still open.");
    world.queue.noteEnded(entry);
    await settled();
    expect(saved()[0]).toMatchObject({ held: "session-ended", detail: "Reviewer r-1 is still open." });
    world.queue.noteClosed({ ...entry, finished: "ended" }, null);
    await settled();
    expect(saved()[0]).toMatchObject({ held: "session-ended", detail: null });
  });

  it("goes on showing one at work that could not be closed, with what went wrong", async () => {
    await startedBy(ask(7), USER);
    world.queue.noteClosed(world.sessions.get("s-7") ?? OTHER, "Could not close it.");
    await settled();
    expect(await world.queue.list()).toBe("- o/r#7 running in session s-7: Could not close it.");
  });

  it("puts one that is asked for again after it was done behind the others", async () => {
    await startedBy(ask(7), USER);
    world.pr = { number: 3, state: "MERGED" };
    await watched();
    world.pr = null;
    world.limit = 0;
    world.now += 1;
    await world.queue.add(ask(8), USER);
    world.now += 1;
    await world.queue.add(ask(7), USER);
    expect((await world.queue.list()).split("\n")).toEqual(["- o/r#8 queued", "- o/r#7 queued"]);
    spawn.mockClear();
    world.limit = 1;
    await settled();
    expect(startedIssues()).toEqual([8]);
  });
});

describe("taking one out", () => {
  it("is refused while its start is under way", async () => {
    let [cut, run] = [(): void => undefined, (): void => undefined];
    world.workDelay = new Promise((resolve) => (cut = resolve));
    const isRun = new Promise<void>((resolve) => (run = resolve));
    spawn.mockImplementationOnce(async (agent, _cwd, _seed, sessionId) => {
      await isRun;
      return { sessionId, agent, seedRuns: true };
    });
    const start = world.starter.start(ask(7), USER);
    await vi.waitFor(() => expect(saved()).toMatchObject([{ state: "starting", run: null }]));
    expect(await world.queue.drop(ask(7), USER)).toContain("being worked on");
    cut();
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled());
    expect(saved()).toMatchObject([{ state: "starting", run: { session: "s-7" } }]);
    expect(await world.queue.drop(ask(7), USER)).toContain("being worked on");
    run();
    await start;
    expect(stateOf(7)).toBe("running");
  });

  it("is refused while an implementer is closed after its merge, and before it is known who runs", async () => {
    await startedBy(ask(7), USER);
    world.pr = { number: 3, state: "MERGED" };
    world.limit = 2; // the one being closed still holds its place
    const said: unknown[] = [];
    removeWorktree.mockImplementation(async () => {
      said.push(await world.queue.drop(ask(7), USER), await world.queue.add(ask(7), USER), await world.starter.start(ask(7), USER));
    });
    await watched();
    await world.queue.idle();
    expect(said).toEqual([expect.stringContaining("being worked on"), expect.stringContaining("already"), expect.stringContaining("is being settled")]);
    expect(stateOf(7)).toBe("done");
    world.canLook = false;
    expect(await world.queue.drop(ask(7), USER)).toContain("cannot tell yet");
  });

  it("is the user's to do, and not for one at work", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    expect(await world.queue.drop(ask(7), "reviewer")).toContain("Only a terminal the user opened");
    expect(await world.queue.drop(ask(9), USER)).toContain("not in the queue");
    expect(await world.queue.drop(ask(7), USER)).toContain("out of the queue");
    expect(await world.queue.list()).toContain("empty");
    world.limit = 1;
    await startedBy(ask(8), USER);
    expect(await world.queue.drop(ask(8), USER)).toContain("being worked on");
    expect([await world.queue.startHeld(onPage(8)), await world.queue.takeOut(onPage(8)), await world.queue.takeOut(onPage(9))]).toEqual([false, false, false]);
    world.facts.set(7, { ...INSIDE, isFromInside: false });
    await world.queue.add(ask(7), USER);
    expect(await world.queue.takeOut(onPage(7))).toBe(true);
    expect((await world.queue.items()).map(({ issue }) => issue)).toEqual([8]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ["held as an outsider's", () => (world.facts.set(7, OUTSIDE), world.queue.add(ask(7), USER))],
    [
      "held after its implementer ended",
      async () => {
        const { session } = await startedBy(ask(7), USER);
        world.running.delete(session);
        await watched();
      },
    ],
    [
      "done",
      async () => {
        await startedBy(ask(7), USER);
        world.pr = { number: 3, state: "MERGED" };
        await watched();
      },
    ],
  ])("is done for one that is %s, for good", async (_what, given) => {
    await given();
    expect(["held", "done"]).toContain(stateOf(7));
    expect(await world.queue.drop(ask(7), USER)).toContain("out of the queue");
    expect(saved()).toEqual([]);
    restart();
    await looked();
    expect(await world.queue.list()).toContain("empty");
  });

  const OUTSIDE = { ...INSIDE, isFromInside: false };
  it.each([
    ["it is open", INSIDE],
    ["it was closed", { ...INSIDE, isOpen: false }],
    ["it is an outsider's", OUTSIDE],
  ])("and put in again for another agent while its facts were read, is started for that one only, though the old answer is that %s", async (_what, old) => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    world.limit = 1;
    let answer = (): void => undefined;
    world.factsDelay = new Promise((resolve) => (answer = resolve));
    const looking = world.queue.pass();
    await new Promise((resolve) => setTimeout(resolve, 20));
    world.factsDelay = Promise.resolve();
    await world.queue.drop(ask(7), USER);
    await world.queue.add({ ...ask(7), agent: "codex" }, USER);
    const answers = [old];
    world.facts.get = () => answers.shift() ?? INSIDE;
    answer();
    await looking;
    await settled();
    expect(spawn.mock.calls.map(([agent]) => agent)).toEqual(["codex"]);
  });

  it("while its facts were read keeps it from being started", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    world.limit = 1;
    const dropped: Promise<string>[] = [];
    world.facts.get = () => {
      dropped.push(world.queue.drop(ask(7), USER));
      return INSIDE;
    };
    await settled();
    expect(await dropped[0]).toContain("out of the queue");
    expect(spawn).not.toHaveBeenCalled();
  });
});
