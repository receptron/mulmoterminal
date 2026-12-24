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
    await looked();
    expect(showAgain.mock.calls).toEqual([[expect.objectContaining({ session: "s-7", worktree: "/wt/7" }), "claude"]]);
    showAgain.mockClear();
    world.running.delete("s-7");
    restart();
    await settled();
    expect(showAgain).not.toHaveBeenCalled();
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

describe("the end of an implementer", () => {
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
});
