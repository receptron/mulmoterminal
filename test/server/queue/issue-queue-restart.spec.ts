// @vitest-environment node
// The issue queue over the ends of its implementers and of the server (#4308), and who may start one directly.
import { beforeEach, describe, expect, it } from "vitest";
import type { BranchPr } from "../../../server/git/pr-of-branch.js";
import { ENDED_UNREADABLE_PASSES, PR_UNREADABLE } from "../../../server/routes/issueSessionWatch.js";
import {
  USER,
  NOW,
  INSIDE,
  ask,
  world,
  spawn,
  recordSpawn,
  noteRecorded,
  showAgain,
  told,
  removeWorktree,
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
} from "./queue-world.js";

beforeEach(newWorld);

describe("after a restart of the server", () => {
  beforeEach(async () => {
    world.running.add("dispatcher");
    await startedBy(ask(7), "dispatcher");
    await world.queue.idle();
    spawn.mockClear();
    restart();
  });

  it("follows an implementer that still runs, for the session that started it", async () => {
    await settled();
    expect(world.sessions.get("s-7")).toMatchObject({ parent: "dispatcher", repo: "o/r", issue: 7, branch: "issue/7", worktree: "/wt/7", finished: null });
    expect(recordSpawn).toHaveBeenCalledWith("s-7", "dispatcher");
    await world.queue.add(ask(8), USER);
    await settled();
    expect(spawn).not.toHaveBeenCalled(); // it holds the one place
  });

  it.each<[string, BranchPr | null | typeof PR_UNREADABLE, string, string | null]>([
    ["merged", { number: 3, state: "MERGED" }, "done", null],
    ["closed", { number: 3, state: "CLOSED" }, "held", "closed-unmerged"],
    ["still open", { number: 3, state: "OPEN" }, "held", "session-ended"],
    ["not there", null, "held", "session-ended"],
    ["unreadable", PR_UNREADABLE, "running", null],
  ])("reads from its pull request, %s, what became of one that no longer runs", async (_what, found, state, held) => {
    world.running.delete("s-7");
    world.pr = found;
    await looked();
    expect([stateOf(7), heldAs(7)]).toEqual([state, held]);
  });

  it("follows one again that the user opened again after it had ended", async () => {
    world.running.delete("s-7");
    await looked();
    expect(heldAs(7)).toBe("session-ended");
    world.running.add("s-7");
    await settled();
    expect(stateOf(7)).toBe("running");
    expect(world.sessions.get("s-7")?.finished).toBeNull();
  });

  it("gives one that still runs its cell, and nothing to one that does not", async () => {
    await settled();
    // The user opens it again, which gives it a cell already.
    world.running.delete("s-7");
    await looked();
    world.running.add("s-7");
    await looked();
    expect(showAgain.mock.calls).toEqual([[expect.objectContaining({ session: "s-7", worktree: "/wt/7" }), "claude"]]);
    showAgain.mockClear();
    world.running.delete("s-7");
    restart();
    await settled();
    expect(showAgain).not.toHaveBeenCalled();
  });

  it("takes up a clean-up the server stopped in, and tells its starter then", async () => {
    await looked();
    const entry = world.sessions.get("s-7");
    if (entry === undefined) throw new Error("not followed");
    world.queue.noteEnded(entry, "merged");
    await world.queue.idle();
    expect(saved()[0]).toMatchObject({ state: "done", isClosePending: true });
    world.pr = { number: 3, state: "MERGED" };
    restart();
    await looked();
    expect(saved()[0]).toMatchObject({ state: "done", isClosePending: false });
    expect(removeWorktree).toHaveBeenCalledWith("/wt/7");
    expect(told).toHaveBeenCalledWith("dispatcher", expect.stringContaining("was merged"));
    restart();
    await looked();
    expect([told.mock.calls.length, world.sessions.size]).toEqual([1, 0]);
  });

  it("goes on with such a clean-up when GitHub could not tell of the end for long", async () => {
    const entry = await world.queue.notReady().then(() => world.sessions.get("s-7"));
    if (entry === undefined) throw new Error("not followed");
    world.queue.noteEnded(entry, "closed");
    await world.queue.idle();
    world.running.delete("s-7");
    world.pr = PR_UNREADABLE;
    restart();
    await world.queue.notReady();
    for (let look = 0; look < ENDED_UNREADABLE_PASSES; look += 1) await watched();
    await settled();
    expect([stateOf(7), saved()[0]?.isClosePending]).toEqual(["running", false]);
    world.pr = { number: 3, state: "CLOSED" };
    await settled();
    await looked();
    expect([heldAs(7), saved()[0]?.isClosePending]).toEqual(["closed-unmerged", false]);
    expect(removeWorktree).toHaveBeenCalledTimes(1);
  });

  it.each<[string, boolean, string, string | null]>([
    ["does not run", false, "held", "session-ended"],
    ["runs", true, "running", null],
  ])("takes the end back when the pull request was opened again before the clean-up, and the session %s", async (_what, runs, state, held) => {
    const entry = await world.queue.notReady().then(() => world.sessions.get("s-7"));
    if (entry === undefined) throw new Error("not followed");
    world.queue.noteEnded(entry, "closed");
    await world.queue.idle();
    if (!runs) world.running.delete("s-7");
    world.pr = { number: 3, state: "OPEN" };
    restart();
    await looked();
    expect(saved()[0]).toMatchObject({ state, held, isClosePending: false });
    expect(removeWorktree).not.toHaveBeenCalled();
    world.running.add("s-7");
    await looked();
    expect([stateOf(7), world.sessions.get("s-7")?.finished]).toEqual(["running", null]);
  });

  it("knows each session's agent as a recorded one before it asks which of them run", async () => {
    noteRecorded.mockClear();
    await world.queue.notReady();
    expect(noteRecorded.mock.calls).toEqual([["s-7"]]);
  });

  it("starts nothing, for startIssueSession either, before it knows which implementers still run", async () => {
    world.canLook = false;
    expect(await world.starter.start(ask(8), USER)).toContain("cannot tell yet");
    world.canLook = true;
    expect(await world.starter.start(ask(8), USER)).toContain("maxIssueSessions");
    expect(world.sessions.get("s-7")?.finished).toBeNull();
    expect(spawn).not.toHaveBeenCalled();
  });

  it("cleans up after one that was merged while the server was down, and tells its starter", async () => {
    world.running.delete("s-7");
    world.pr = { number: 3, state: "MERGED" };
    await world.queue.notReady();
    await watched();
    await world.queue.idle();
    expect(stateOf(7)).toBe("done");
    expect(removeWorktree).toHaveBeenCalledWith("/wt/7");
    expect(told).toHaveBeenCalledWith("dispatcher", expect.stringContaining("was merged"));
  });

  it("sees a merge GitHub could not tell of for long, and still cleans up", async () => {
    world.running.delete("s-7");
    world.pr = PR_UNREADABLE;
    await world.queue.notReady();
    for (let look = 0; look < ENDED_UNREADABLE_PASSES; look += 1) await watched();
    expect(world.sessions.get("s-7")?.finished).toBe("ended");
    await settled();
    expect(stateOf(7)).toBe("running");
    world.pr = { number: 3, state: "MERGED" };
    await settled();
    await watched();
    await world.queue.idle();
    expect(stateOf(7)).toBe("done");
    expect(removeWorktree).toHaveBeenCalledTimes(1);
  });

  it.each<[string, boolean, string | undefined, string]>([
    ["still runs", true, "s-7", "running"],
    ["does not run", false, undefined, "held"],
  ])("takes up one that was being started when its session %s", async (_what, runs, followed, state) => {
    world.disk = saved().map((item) => ({ ...item, state: "starting", beganAtMs: null }));
    if (!runs) world.running.delete("s-7");
    restart();
    await settled();
    expect(world.sessions.get("s-7")?.session).toBe(followed);
    expect(saved()[0]).toMatchObject({ state, held: runs ? null : "server-stopped" });
    expect(spawn).not.toHaveBeenCalled();
  });

  it("leaves one to the user that was being started, since an agent may be in its worktree", async () => {
    world.disk = saved().map((item) => ({ ...item, state: "starting", run: null }));
    restart();
    await settled();
    expect(spawn).not.toHaveBeenCalled();
    expect(await world.queue.list()).toContain("stopped while it was being started");
  });

  it("goes on with what waited", async () => {
    world.limit = 0;
    await world.queue.add(ask(8), USER);
    await settled();
    world.limit = 2;
    restart();
    await settled();
    expect(startedIssues()).toEqual([8]);
  });
});

it("knows the agent of a new implementer as a recorded one before it runs", async () => {
  spawn.mockImplementationOnce(async (agent, _cwd, _seed, sessionId) => {
    expect(noteRecorded).toHaveBeenCalledWith("s-7");
    return { sessionId, agent, seedRuns: true };
  });
  await startedBy(ask(7), USER);
});

describe("an implementer whose first prompt may not have been sent", () => {
  beforeEach(async () => {
    world.sendsSeed = false;
    await startedBy(ask(7), USER);
    await world.queue.idle();
  });
  const doubt = "Look at its cell";

  it.each(["starting", "running"])("is shown to the user after a restart that found it %s, and keeps its place", async (state) => {
    expect(await world.queue.list()).not.toContain(doubt);
    world.disk = saved().map((item) => ({ ...item, state }));
    restart();
    await looked();
    expect(await world.queue.list()).toContain(doubt);
    expect(stateOf(7)).toBe("running");
    expect(await world.starter.start(ask(8), USER)).toContain("maxIssueSessions");
  });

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

  it("is shown when the user has opened it again too", async () => {
    world.running.delete("s-7");
    await looked();
    expect(heldAs(7)).toBe("session-ended");
    world.running.add("s-7");
    await settled();
    expect(await world.queue.list()).toContain(doubt);
  });

  it.each(["before", "after"])("is not one whose prompt was sent %s its start was saved", async (when) => {
    const wasSent = spawn.mock.calls[0]?.[4];
    if (when === "after") wasSent?.();
    else {
      world.limit = 2;
      world.sendsSeed = true;
      await startedBy(ask(8), USER);
    }
    await world.queue.idle();
    restart();
    await looked();
    const list = (await world.queue.list()).split("\n");
    expect(list.find((line) => line.includes(when === "after" ? "#7" : "#8"))).not.toContain(doubt);
  });
});

/** Sets how long GitHub takes to say how a pull request stands, and answers what ends that. */
function heldBack(): () => void {
  let answer: () => void = () => undefined;
  world.prDelay = new Promise<void>((resolve) => (answer = resolve));
  return answer;
}

describe("the end of an implementer", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["and followed again", () => world.queue.notReady()],
    ["and not looked at since", async () => undefined],
  ])("is not settled once the user has opened it again %s, while GitHub was asked", async (_what, meanwhile) => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await watched();
    const answer = heldBack();
    const passing = world.queue.pass();
    await new Promise((resolve) => setTimeout(resolve, 20));
    world.running.add("s-7");
    await meanwhile();
    answer();
    await passing;
    expect(stateOf(7)).toBe("running");
    world.pr = { number: 3, state: "MERGED" };
    await looked();
    await looked();
    expect([stateOf(7), saved()[0]?.isClosePending]).toEqual(["done", false]);
  });

  it("is not taken back while this server is about to clean up after it", async () => {
    const entry = await startedBy(ask(7), USER);
    world.queue.noteEnded(entry, "merged");
    await settled();
    expect(saved()[0]).toMatchObject({ state: "done", isClosePending: true });
  });

  it("stays as it is for a close that began while GitHub was asked", async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await watched();
    const entry = world.sessions.get("s-7");
    world.pr = { number: 3, state: "MERGED" };
    const answer = heldBack();
    const passing = world.queue.pass();
    await new Promise((resolve) => setTimeout(resolve, 20));
    world.sessions.delete("s-7");
    answer();
    await passing;
    expect(entry?.finished).toBe("ended");
  });

  it("is not settled by what an earlier look at the same one had seen", async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await watched();
    const answer = heldBack();
    const passing = world.queue.pass();
    await new Promise((resolve) => setTimeout(resolve, 20));
    world.running.add("s-7");
    await world.queue.notReady();
    world.running.delete("s-7");
    answer();
    await passing;
    expect(stateOf(7)).toBe("running");
  });

  it("is taken back once the user has opened it again, before the queue has looked too", async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    world.pr = { number: 3, state: "OPEN" };
    await watched();
    expect([world.sessions.get("s-7")?.finished, stateOf(7)]).toEqual(["ended", "running"]);
    world.running.add("s-7");
    expect(await world.starter.start(ask(8), USER)).toContain("maxIssueSessions");
    expect(world.sessions.get("s-7")?.finished).toBeNull();
  });

  it("is not seen in one that was opened again while GitHub was asked, and one being closed is not followed again", async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    let answer: () => void = () => undefined;
    world.prDelay = new Promise<void>((resolve) => (answer = resolve));
    const watching = watched();
    await new Promise((resolve) => setTimeout(resolve, 20));
    world.running.add("s-7");
    answer();
    await watching;
    const entry = world.sessions.get("s-7");
    expect(entry?.finished).toBeNull();
    if (entry) entry.finished = "ended";
    world.closing.add("o/r#7");
    await world.queue.notReady();
    expect(world.sessions.get("s-7")).toBe(entry);
  });

  it("is left to its close while that goes on, and an earlier one's says nothing about the next", async () => {
    const first = await startedBy(ask(7), USER);
    world.sessions.delete("s-7");
    await settled();
    expect(stateOf(7)).toBe("running");
    expect(world.sessions.has("s-7")).toBe(false);
    world.running.delete("s-7");
    await startedBy(ask(7), USER);
    world.queue.noteEnded(first, "merged");
    await world.queue.idle();
    expect(stateOf(7)).toBe("running");
  });
});

describe("a start on an issue that had an implementer", () => {
  it("waits until its end was looked at, and while it is closed", async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    expect(await world.starter.start(ask(7), USER)).toContain("is being settled");
    await watched();
    world.closing.add("o/r#7");
    expect(await world.starter.start(ask(7), USER)).toContain("is being settled");
    world.closing.clear();
    expect((await startedBy(ask(7), USER)).session).toBe("s-7-again");
  });

  it("is not undone by a merge of the earlier one that GitHub tells of late", async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await watched();
    const first = world.sessions.get("s-7");
    world.pr = { number: 3, state: "MERGED" };
    let answer: () => void = () => undefined;
    world.prDelay = new Promise<void>((resolve) => (answer = resolve));
    const passing = world.queue.pass();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await startedBy(ask(7), USER);
    answer();
    await passing;
    expect([first?.finished, stateOf(7)]).toEqual(["ended", "running"]);
  });
});

describe("a start by a session that is not known to be the user's", () => {
  it("is made for an open issue from inside, and for the user whatever GitHub says", async () => {
    world.limit = 5;
    expect(await world.starter.start(ask(7), "helper")).toMatchObject({ issue: 7, parent: "helper" });
    world.facts.set(8, null);
    expect(await world.starter.start(ask(8), USER)).toMatchObject({ issue: 8 });
  });

  it.each<[string, () => unknown, string]>([
    ["somebody outside wrote", () => world.facts.set(7, { ...INSIDE, isFromInside: false }), "somebody outside"],
    ["is closed", () => world.facts.set(7, { ...INSIDE, isOpen: false }), "is closed"],
    ["GitHub says nothing of", () => world.facts.set(7, null), "did not say"],
  ])("is not made for one that %s", async (_what, given, said) => {
    given();
    expect(await world.starter.start(ask(7), "helper")).toContain(said);
    expect(spawn).not.toHaveBeenCalled();
    expect(await world.queue.list()).toContain("empty");
  });

  it.each<[string, () => Promise<unknown>]>([
    ["was seen", () => watched()],
    ["was brought about by a close", async () => world.sessions.delete("s-7")],
  ])("is not made on one whose implementer's end %s and is not settled, which the user can still start", async (_what, given) => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await given();
    expect(await world.starter.start(ask(7), "helper")).toContain("is being settled");
    expect(await world.starter.start(ask(7), USER)).toMatchObject({ issue: 7, session: "s-7-again" });
  });

  it("is not made for one held for the user, which the user can still start", async () => {
    world.facts.set(7, { ...INSIDE, isFromInside: false });
    await world.queue.add(ask(7), USER);
    world.facts.set(7, INSIDE);
    expect(await world.starter.start(ask(7), "helper")).toContain("held for the user");
    expect(heldAs(7)).toBe("outsider");
    expect(await world.starter.start(ask(7), USER)).toMatchObject({ issue: 7 });
  });

  it("is made for an implementer only when the issue came out of its work", async () => {
    world.limit = 5;
    await startedBy(ask(7), USER);
    expect(await world.starter.start(ask(8), "s-7")).toContain("older than your work");
    world.facts.set(9, { ...INSIDE, createdAtMs: NOW });
    expect(await world.starter.start(ask(9), "s-7")).toMatchObject({ issue: 9, parent: "s-7" });
    expect(saved().map(({ issue, from }) => [issue, from])).toEqual([
      [7, null],
      [9, "o/r#7"],
    ]);
  });
});

describe("a server that is stopping", () => {
  it("changes nothing for what was asked before and is answered only then", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await settled();
    let answer: () => void = () => undefined;
    world.factsDelay = new Promise<void>((resolve) => (answer = resolve));
    const adding = world.queue.add(ask(8), USER);
    await new Promise((resolve) => setTimeout(resolve, 20));
    await world.queue.stop();
    const before = structuredClone(world.disk);
    answer();
    expect(await adding).toContain("stopping");
    expect(await world.queue.drop(ask(7), USER)).toContain("stopping");
    expect(world.disk).toEqual(before);
  });

  it("takes nothing up for a look, and lets go of nothing for a drop, that it stopped during", async () => {
    world.limit = 0;
    await world.queue.add(ask(7), USER);
    await world.queue.idle();
    const asksWhoTheyAre = world.users.has.bind(world.users);
    let stopping: Promise<void> | undefined;
    world.users.has = (session) => {
      stopping = world.queue.stop();
      return asksWhoTheyAre(session);
    };
    expect(await world.queue.drop(ask(7), USER)).toContain("stopping");
    await stopping;
    expect(stateOf(7)).toBe("queued");

    world.disk = saved().map((item) => ({ ...item, state: "starting" }));
    const before = structuredClone(world.disk);
    restart();
    const looking = world.queue.notReady();
    await world.queue.stop();
    expect(await looking).toContain("stopping");
    expect(world.disk).toEqual(before);
  });
});
