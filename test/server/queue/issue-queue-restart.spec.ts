// @vitest-environment node
// The issue queue over the ends of its implementers and of the server (#4308), and who may start one directly.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { STOPPED_LOOK_INTERVAL_MS } from "../../../server/queue/issue-queue.js";
import { isSavedQueue } from "../../../server/queue/queue-rules.js";
import type { BranchPr } from "../../../server/git/pr-of-branch.js";
import { ENDED_UNREADABLE_PASSES, PR_UNREADABLE } from "../../../server/routes/issueSessionWatch.js";
import {
  USER,
  NOW,
  INSIDE,
  OTHER,
  ask,
  world,
  spawn,
  recordSpawn,
  noteRecorded,
  prOf,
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

  it("leaves one that ended to the user, who may open it again, also over another restart", async () => {
    world.running.delete("s-7");
    await looked();
    expect(heldAs(7)).toBe("session-ended");
    world.running.add("s-7");
    await looked();
    restart();
    await looked();
    expect([heldAs(7), world.sessions.size]).toEqual(["session-ended", 0]);
    expect(await world.starter.start(ask(8), USER)).toMatchObject({ issue: 8 }); // it holds no place
  });

  it("gives one that still runs its cell, and nothing to one that does not", async () => {
    await settled();
    await settled();
    expect(showAgain.mock.calls).toEqual([[expect.objectContaining({ session: "s-7", worktree: "/wt/7" }), "claude"]]);
    showAgain.mockClear();
    world.running.delete("s-7");
    restart();
    await settled();
    expect(showAgain).not.toHaveBeenCalled();
  });

  it("does again a clean-up the server stopped in, and tells its starter then", async () => {
    world.pr = { number: 3, state: "MERGED" };
    let stoppedIn: unknown;
    removeWorktree.mockImplementationOnce(async () => {
      stoppedIn = structuredClone(world.disk);
    });
    await looked();
    expect(stoppedIn).toMatchObject([{ state: "running", run: { session: "s-7" } }]);
    world.disk = stoppedIn;
    [told, removeWorktree].forEach((fn) => fn.mockClear());
    restart();
    await looked();
    expect(stateOf(7)).toBe("done");
    expect(removeWorktree).toHaveBeenCalledWith("/wt/7");
    expect(told.mock.calls).toEqual([["dispatcher", expect.stringContaining("was merged")]]);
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

  it("is told of a merge GitHub could not tell of for long, and says that nothing was closed", async () => {
    world.running.delete("s-7");
    world.pr = PR_UNREADABLE;
    await world.queue.notReady();
    for (let look = 0; look < ENDED_UNREADABLE_PASSES; look += 1) await looked();
    expect(heldAs(7)).toBe("session-ended");
    world.pr = { number: 3, state: "MERGED" };
    world.now += STOPPED_LOOK_INTERVAL_MS;
    await settled();
    expect(await world.queue.list()).toMatch(/#7 done: .*nothing was closed.*\/wt\/7/);
    expect(removeWorktree).not.toHaveBeenCalled();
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

  it("is not shown as one to look at when it does not run any more", async () => {
    world.running.delete("s-7");
    restart();
    await world.queue.notReady();
    expect(await world.queue.list()).toBe("- o/r#7 running in session s-7");
  });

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

  it("is shown without a restart too once the prompt is long overdue, until it was sent", async () => {
    await settled();
    expect(await world.queue.list()).not.toContain(doubt);
    world.now += 300_000;
    await settled();
    expect(await world.queue.list()).toContain(doubt);
    spawn.mock.calls[0]?.[4]();
    await settled();
    expect(await world.queue.list()).not.toContain(doubt);
  });

  it.each([
    ["ended", null, `See whether /wt/7 is still there`],
    ["ended with something left before", "Could not close it.", "What was left before: Could not close it."],
  ])("is not one to look at any more once it has %s", async (_what, left, onceMerged) => {
    const [entry] = world.sessions.values();
    if (!entry) throw new Error("none was started");
    await world.queue.noteClosed(entry, left);
    world.now += 300_000;
    await settled();
    expect(await world.queue.list()).toContain(doubt);
    await world.queue.noteEnded(entry);
    expect(saved()[0]).toMatchObject({ state: "held", held: "session-ended", detail: left });
    world.pr = { number: 3, state: "MERGED" };
    world.now += 3_600_000;
    await settled();
    expect(saved()[0]).toMatchObject({ state: "done", detail: expect.stringContaining(onceMerged) });
  });

  it.each(["a restart", "a long time"])("is shown beside what a close could not do, after %s, and leaves that when it was sent", async (after) => {
    const [entry] = world.sessions.values();
    if (entry) await world.queue.noteClosed(entry, "Could not close it.");
    if (after === "a restart") restart();
    else world.now += 300_000;
    await looked();
    if (after === "a restart") restart();
    await looked();
    expect(saved()[0]?.detail).toMatch(/^Could not close it. (?!.*first prompt.*first prompt).*first prompt/);
    if (after === "a restart") return;
    spawn.mock.calls[0]?.[4]();
    await settled();
    expect(saved()[0]?.detail).toBe("Could not close it.");
  });

  it("is not looked for in a session that does not run any more", async () => {
    world.running.delete("s-7");
    world.now += 300_000;
    await settled();
    expect(await world.queue.list()).not.toContain(doubt);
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

describe("an implementer of the server before this one", () => {
  const NEWER = 8;
  beforeEach(async () => {
    await startedBy(ask(7), USER);
    await world.queue.idle();
    world.limit = 2;
    restart();
  });
  it.each([
    ["queues", "running"],
    ["queues", "starting"],
    ["starts", "running"],
    ["starts", "starting"],
  ])("asks as one though its work ends before the answer: it %s an issue, and was saved as %s", async (what, state) => {
    world.disk = saved().map((item) => ({ ...item, state }));
    world.facts.set(NEWER, { ...INSIDE, createdAtMs: NOW + 1000 });
    const answer = factsHeldBack();
    const asked = what === "queues" ? world.queue.add(ask(NEWER), "s-7") : world.starter.start(ask(NEWER), "s-7");
    await world.queue.notReady();
    const [entry] = world.sessions.values();
    if (entry) {
      entry.finished = "merged";
      world.queue.noteClosed(entry, null);
    }
    await world.queue.idle();
    answer();
    await asked;
    await settled();
    expect(saved().find(({ issue }) => issue === NEWER)?.from).toBe("o/r#7");
  });
});

/** Sets how long GitHub takes to say how a pull request stands, and answers what ends that. */
function heldBack(): () => void {
  let answer: () => void = () => undefined;
  world.prDelay = new Promise<void>((resolve) => (answer = resolve));
  return answer;
}

/** The same for what an issue is. */
it.each([
  ["running", 0],
  ["starting", 0],
  ["starting", 5000],
])("holds an implementer that was saved as %s to its work, though it ends before it is known who runs", async (state, laterMs) => {
  world.limit = 5;
  await startedBy(ask(7), USER);
  await world.queue.idle();
  world.disk = saved().map((item) => ({ ...item, state, ...(state === "starting" ? { beganAtMs: null } : {}) }));
  restart();
  let look = (): void => undefined;
  world.lookDelay = new Promise((resolve) => (look = resolve));
  world.facts.set(8, { ...INSIDE, createdAtMs: laterMs === 0 ? INSIDE.createdAtMs : NOW + laterMs });
  const starting = world.starter.start(ask(8), "s-7");
  await new Promise((resolve) => setTimeout(resolve, 20));
  world.running.delete("s-7");
  look();
  const said = await starting;
  if (laterMs === 0) expect(said).toContain("older than your work");
  else expect(saved().find(({ issue }) => issue === 8)?.from).toBe("o/r#7");
});

describe("a server that stops while an end is being noted", () => {
  it("says so, and leaves it to the next one", async () => {
    const entry = await startedBy(ask(7), USER);
    expect(await world.queue.noteEnded(entry)).toBe(true);
    world.limit = 5;
    const other = await startedBy(ask(8), USER);
    const noting = world.queue.noteEnded(other);
    const stopping = world.queue.stop();
    expect(await noting).toBe(false);
    await stopping;
    expect(await world.queue.noteEnded(other)).toBe(false);
    expect(await world.queue.noteEnded({ ...other, issue: 9 })).toBe(false);
    expect(saved().find(({ issue }) => issue === 8)?.state).toBe("running");
  });
});

function factsHeldBack(): () => void {
  let answer: () => void = () => undefined;
  world.factsDelay = new Promise<void>((resolve) => (answer = resolve));
  return answer;
}

describe("an issue whose implementer stopped", () => {
  beforeEach(async () => {
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    await looked();
    expect(heldAs(7)).toBe("session-ended");
    world.now += STOPPED_LOOK_INTERVAL_MS;
  });

  it.each<[string, BranchPr | null | typeof PR_UNREADABLE, string, string | null]>([
    ["merged", { number: 3, state: "MERGED" }, "done", null],
    ["closed", { number: 3, state: "CLOSED" }, "held", "closed-unmerged"],
    ["still open", { number: 3, state: "OPEN" }, "held", "session-ended"],
    ["not there", null, "held", "session-ended"],
    ["unreadable", PR_UNREADABLE, "held", "session-ended"],
  ])("follows its pull request, %s, which the user may go on with", async (_what, found, state, held) => {
    world.pr = found;
    await settled();
    expect([stateOf(7), heldAs(7)]).toEqual([state, held]);
  });

  it("is asked about by its own branch, and only what is newer than its start", async () => {
    prOf.mockClear();
    await settled();
    expect(prOf.mock.calls).toEqual([["o/r", "issue/7", saved()[0]?.run?.startedAtMs]]);
    expect(saved()[0]?.run?.startedAtMs).toBeGreaterThan(0);
  });

  it("goes on saying what was left of it once it is merged", async () => {
    world.queue.noteClosed({ ...OTHER, session: "s-7", issue: 7, finished: "ended" }, "Could not close reviewer sessions r-1.");
    world.pr = { number: 3, state: "MERGED" };
    await settled();
    expect(await world.queue.list()).toMatch(/#7 done: .*merged.*Could not close reviewer sessions r-1/);
  });

  it("is on disk as soon as that can be written, though nothing changes any more", async () => {
    world.queue.noteClosed({ ...OTHER, session: "s-7", issue: 7, finished: "ended" }, "left");
    await world.queue.idle();
    world.isSavable = false;
    world.queue.noteClosed({ ...OTHER, session: "s-7", issue: 7, finished: "ended" }, "left since");
    await world.queue.idle();
    expect(saved()[0]?.detail).toBe("left");
    world.isSavable = true;
    await settled();
    expect(saved()[0]?.detail).toBe("left since");
  });

  it("is done when the pull request that was closed is merged after all", async () => {
    world.pr = { number: 3, state: "CLOSED" };
    await settled();
    world.pr = { number: 3, state: "MERGED" };
    await settled();
    expect(heldAs(7)).toBe("closed-unmerged"); // GitHub is asked seldom
    world.now += STOPPED_LOOK_INTERVAL_MS;
    await settled();
    expect(stateOf(7)).toBe("done");
  });

  it("is not settled by the pull request of the one before, once it was started again", async () => {
    world.pr = { number: 3, state: "MERGED" };
    const answer = heldBack();
    const passing = world.queue.pass();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await startedBy(ask(7), USER);
    answer();
    await passing;
    expect(stateOf(7)).toBe("running");
  });

  it("keeps what an earlier implementer's end says from the next one", async () => {
    const first = world.sessions.get("s-7") ?? OTHER;
    await startedBy(ask(7), USER);
    world.queue.noteEnded(first);
    world.queue.noteClosed({ ...first, finished: "merged" }, null);
    await world.queue.idle();
    expect(stateOf(7)).toBe("running");
  });
});

it("does not see the end of one that was opened again while GitHub was asked", async () => {
  await startedBy(ask(7), USER);
  world.running.delete("s-7");
  const answer = heldBack();
  const watching = watched();
  await new Promise((resolve) => setTimeout(resolve, 20));
  // Its place was never free, so it does not take one back.
  expect(await world.starter.start(ask(8), USER)).toContain("maxIssueSessions allows (1)");
  world.running.add("s-7");
  answer();
  await watching;
  expect([world.sessions.get("s-7")?.finished, stateOf(7)]).toEqual([null, "running"]);
});

describe("a start on an issue that had an implementer", () => {
  it("waits until its end was looked at, and while it is closed", async () => {
    world.limit = 2; // the one that stopped, or is being closed, still holds its place
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    expect(await world.starter.start(ask(7), USER)).toContain("is being settled");
    await watched();
    world.closing.set("o/r#7", Promise.resolve());
    expect(await world.starter.start(ask(7), USER)).toContain("is being settled");
    world.closing.clear();
    expect((await startedBy(ask(7), USER)).session).toBe("s-7-again");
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

  it("is not made on one whose implementer stopped, which the user can still start", async () => {
    world.limit = 2;
    await startedBy(ask(7), USER);
    world.running.delete("s-7");
    expect(await world.starter.start(ask(7), "helper")).toContain("is being settled");
    await watched();
    expect(await world.starter.start(ask(7), "helper")).toContain("held for the user");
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
    const author = world.sessions.get("s-7") ?? OTHER;
    // Its work ends while it asks, before anything was looked up: it does not get a helper's say by that.
    const answer = factsHeldBack();
    const starting = world.starter.start(ask(8), "s-7");
    author.finished = "merged";
    world.sessions.delete("s-7");
    world.queue.noteClosed(author, null);
    answer();
    expect(await starting).toContain("older than your work");
    expect(stateOf(7)).toBe("done");
    world.disk = saved().map((item) => ({ ...item, state: "running" }));
    restart();
    await settled();
    world.facts.set(9, { ...INSIDE, createdAtMs: NOW });
    expect(await world.starter.start(ask(9), "s-7")).toMatchObject({ issue: 9, parent: "s-7" });
    expect(saved().map(({ issue, from }) => [issue, from])).toEqual([
      [7, null],
      [9, "o/r#7"],
    ]);
  });
});

it("holds an implementer of the server before to its own work, also when that ends while it asks", async () => {
  world.limit = 5;
  await startedBy(ask(7), USER);
  await world.queue.idle();
  restart();
  const answer = factsHeldBack();
  const starting = world.starter.start(ask(8), "s-7");
  await vi.waitFor(() => expect(world.sessions.has("s-7")).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 20));
  world.queue.noteClosed({ ...OTHER, session: "s-7", issue: 7, finished: "merged" }, null);
  answer();
  expect(await starting).toContain("older than your work");
});

describe("a saved queue", () => {
  it("is taken only when each issue, and each session, is in it once", async () => {
    world.limit = 2;
    await startedBy(ask(7), USER);
    await startedBy(ask(8), USER);
    const [seven, eight] = saved();
    if (!seven || !eight) throw new Error("expected both");
    expect(isSavedQueue([seven, eight])).toBe(true);
    expect(isSavedQueue([seven, { ...eight, issue: 7, repo: "O/R" }])).toBe(false);
    expect(isSavedQueue([seven, { ...eight, run: seven.run }])).toBe(false);
    expect(isSavedQueue([seven, eight].map((item) => ({ ...item, state: "queued", beganAtMs: null, run: null })))).toBe(true);
    expect(isSavedQueue([seven, { issue: 8 }])).toBe(false);
  });
});

it("writes the end of the only issue once that is possible, with nothing else to do", async () => {
  const entry = await startedBy(ask(7), USER);
  world.isSavable = false;
  world.queue.noteClosed({ ...entry, finished: "merged" }, null);
  await settled();
  expect(stateOf(7)).toBe("running");
  world.isSavable = true;
  await settled();
  expect(stateOf(7)).toBe("done");
});

describe("a server that is stopping", () => {
  it("tries once more to save what it could not", async () => {
    const entry = await startedBy(ask(7), USER);
    world.isSavable = false;
    world.queue.noteClosed({ ...entry, finished: "merged" }, null);
    await world.queue.idle();
    world.isSavable = true;
    await world.queue.stop();
    expect(stateOf(7)).toBe("done");
  });

  it("leaves it to the next one what became of a session it took with it", async () => {
    await startedBy(ask(7), USER);
    await world.queue.stop();
    world.running.delete("s-7");
    await watched();
    await world.queue.idle();
    expect(stateOf(7)).toBe("running");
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
