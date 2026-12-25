// @vitest-environment node
// A review over a restart of the server (#4308): both agents go on in tmux, and the author waits for a line only the
// server can type. Each test runs two servers, one after the other, on one saved file.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { AUTHOR, aWhile, HEAD, LGTM, newWorld, NEXT, REVIEWER, server, stoppedInRound1, stopServers, told, world } from "../../support/restartedReviews.js";

beforeEach(newWorld);
afterEach(stopServers);

describe("a round that was under way when the server stopped", () => {
  it("is waited for again, and its author told", async () => {
    await stoppedInRound1();
    const next = server();
    await next.resume();
    await aWhile();
    expect(world.toAuthor).toEqual([]);
    world.reply = LGTM;
    await told(1);
    expect(world.toAuthor[0]).toMatch(/round 1\/3.*Merge condition met/);
    expect(next.adopted).toEqual(["/src/repo", REVIEWER]);
    expect(next.spawned.parentOf(REVIEWER)).toBe(AUTHOR);
    expect(next.spawned.lastSentTo(REVIEWER)).toBe(world.seed);
    expect(world.readFrom).toEqual([`/dir/of/${REVIEWER}`]);
  });

  it("cannot be asked for beside itself", async () => {
    await stoppedInRound1();
    const next = server();
    await next.resume();
    expect(await next.ask("requestReview")).toMatch(/Round 1 of owner\/repo#7 is still running/);
  });

  it("takes the answer of a reviewer that has ended meanwhile", async () => {
    await stoppedInRound1();
    world.running.delete(REVIEWER);
    world.reply = LGTM;
    await server().resume();
    await told(1);
    expect(world.toAuthor[0]).toMatch(/Merge condition met/);
  });

  it("takes that answer also when one more server stopped while it was looking for it", async () => {
    await stoppedInRound1();
    world.running.delete(REVIEWER);
    [world.reply, world.isReadSlow] = [LGTM, true];
    const second = server();
    await second.resume();
    expect(await second.ask("requestReview")).toMatch(/still running/);
    await second.stop();
    world.isReadSlow = false;
    await server().resume();
    await told(1);
    expect(world.toAuthor[0]).toMatch(/Merge condition met/);
  });

  it("can be ended while that answer is looked for", async () => {
    await stoppedInRound1();
    world.running.delete(REVIEWER);
    world.isReadSlow = true;
    const next = server();
    await next.resume();
    expect(await next.ask("endReview")).toMatch(/Its reviewer had ended already/);
  });

  it("is saved together with what the author sent for it", async () => {
    await stoppedInRound1();
    const states = world.writes.map((state) => JSON.parse(state) as ReviewLoop[]).filter((loops) => loops.some(({ awaited }) => awaited));
    expect(states.length).toBeGreaterThan(0);
    states.flat().forEach((loop) => expect(loop.lastSent).toBe(loop.awaited?.sent));
  });

  it("does not send the author to a reviewer that has ended for its review", async () => {
    await stoppedInRound1();
    world.running.delete(REVIEWER);
    world.reply = `REVIEW VERDICT: CHANGES REQUESTED (world.head ${HEAD})`;
    await server().resume();
    await told(1);
    expect(world.toAuthor[0]).toMatch(/gh pr view 7 .*--comments/);
  });

  it("leaves alone whoever opened the reviewer's session again, and has another one started", async () => {
    await stoppedInRound1();
    world.reopened.add(REVIEWER);
    const next = server();
    await next.resume();
    await told(1);
    expect(world.toAuthor[0]).toMatch(/no longer running/);
    expect(next.spawned.parentOf(REVIEWER)).toBeUndefined();
    expect(await next.ask("requestReview", { reviewer: REVIEWER })).not.toMatch(/Round 1 of .* was sent/);
    expect(await next.ask("endReview")).toMatch(/Its reviewer had ended already/);
    expect(world.retired).toEqual([REVIEWER]);
    // The worktree is what they work in now.
    expect([world.dropped, world.closed]).toEqual([[], []]);
    expect(await next.ask("requestReview")).toMatch(/Round 1 of/);
  });

  it("leaves what they work in when its author has ended too", async () => {
    await stoppedInRound1();
    world.reopened.add(REVIEWER);
    world.running.delete(AUTHOR);
    const next = server();
    await next.resume();
    await aWhile();
    // Asked to drop no worktree at all.
    expect([next.loops.size, world.dropped.map(({ workspace }) => workspace), world.closed]).toEqual([0, [null], []]);
  });

  it("ends with its author also when somebody has opened that session again", async () => {
    await stoppedInRound1();
    world.reopened.add(AUTHOR);
    world.reply = LGTM;
    const next = server();
    await next.resume();
    await vi.waitFor(() => expect(world.closed).toEqual([REVIEWER]));
    await aWhile();
    expect([next.loops.size, world.toAuthor]).toEqual([0, []]);
  });

  it("was none when the server stopped before it had typed the request", async () => {
    world.isSeedLate = true;
    await stoppedInRound1();
    const next = server();
    await next.resume();
    await told(1);
    expect(world.toAuthor[0]).toMatch(/round 1 did not finish and was not counted\. Call requestReview again without `reviewer`/);
    await vi.waitFor(() => expect(world.closed).toEqual([REVIEWER]));
    expect(world.dropped.map(({ workspace }) => workspace)).toEqual(["/review/7"]);
    expect(await next.ask("requestReview")).toMatch(/Round 1 of/);
  });

  it("is one once the request was typed, also when that was after the start", async () => {
    world.isSeedLate = true;
    const first = server();
    await first.ask("requestReview");
    world.typeSeed();
    await first.stop();
    const next = server();
    await next.resume();
    world.reply = LGTM;
    await told(1);
    expect(world.toAuthor[0]).toMatch(/Merge condition met/);
    expect(world.closed).toEqual([]);
  });

  it("still leaves it alone after one more restart, with nothing left to tell", async () => {
    world.reply = LGTM;
    const first = server();
    await first.ask("requestReview");
    await told(1);
    await vi.waitFor(() => expect(first.loops.get("owner/repo#7")).not.toHaveProperty("untold"));
    await first.stop();
    world.reopened.add(REVIEWER);
    const second = server();
    await second.resume();
    await second.stop();
    // To the third server it looks like one that runs on from before.
    world.reopened.clear();
    const third = server();
    await third.resume();
    expect(await third.ask("endReview")).toMatch(/Its reviewer had ended already/);
    expect(world.closed).toEqual([]);
  });

  it("closes one started in the place of an ended one also when no round comes of it", async () => {
    await stoppedInRound1();
    world.running.delete(REVIEWER);
    const next = server();
    await next.resume();
    await told(1);
    world.unreadable = true;
    expect(await next.ask("requestReview")).toMatch(/Cannot be read\. The reviewer was closed/);
    expect(world.closed).toEqual([REVIEWER]);
  });

  it("closes the one that is started in the place of an ended one", async () => {
    await stoppedInRound1();
    world.running.delete(REVIEWER);
    const next = server();
    await next.resume();
    await told(1);
    await next.ask("requestReview");
    expect(await next.ask("endReview")).toMatch(/Ended the review/);
    expect(world.closed).toEqual([REVIEWER]);
  });

  it("says so when its reviewer ended without one, and has another started at the next request", async () => {
    await stoppedInRound1();
    world.running.delete(REVIEWER);
    const next = server();
    await next.resume();
    await told(1);
    expect(world.toAuthor[0]).toMatch(/no longer running, so round 1 did not finish/);
    expect(await next.ask("requestReview")).toMatch(/Round 1 of/);
  });

  it("goes with its reviewer and worktree when its author has ended", async () => {
    await stoppedInRound1();
    world.running.delete(AUTHOR);
    const next = server();
    await next.resume();
    await vi.waitFor(() => expect(world.dropped).toHaveLength(1));
    expect(world.closed).toEqual([REVIEWER]);
    expect(next.loops.size).toBe(0);
    await next.stop();
    expect(world.saved).toBe("[]");
  });

  it("is not touched before it is known which sessions run", async () => {
    await stoppedInRound1();
    world.isSettled = false;
    const next = server();
    const resumed = next.resume();
    await aWhile();
    expect(await next.ask("requestReview")).toMatch(/has just started/);
    expect(await next.ask("endReview")).toMatch(/has just started/);
    expect([next.isSettling(), next.adopted]).toEqual([true, []]);
    expect(next.loops.size).toBe(1);
    expect(world.closed).toEqual([]);
    world.isSettled = true;
    await resumed;
    expect(next.isSettling()).toBe(false);
    world.reply = LGTM;
    await told(1);
  });
});

it("tells an author who named its reviewer to go on without one when that ended before a restart", async () => {
  world.authorAway = true;
  world.running.add(REVIEWER);
  const first = server();
  first.spawned.recordSpawn(REVIEWER, AUTHOR);
  await first.ask("requestReview", { reviewer: REVIEWER });
  world.running.delete(REVIEWER);
  await vi.waitFor(() => expect(first.loops.get("owner/repo#7")?.untold).toEqual({ kind: "gone" }));
  await first.stop();
  world.authorAway = false;
  await server().resume();
  await told(1);
  expect(world.toAuthor[0]).toMatch(/Call requestReview again without `reviewer`/);
  // Its session was one the author started, with a cell of its own.
  expect(world.retired).toEqual([]);
});

describe("a round that had ended", () => {
  async function endedUntold(answer = LGTM): Promise<void> {
    [world.authorAway, world.reply] = [true, answer];
    const first = server();
    await first.ask("requestReview");
    await vi.waitFor(() => expect(first.loops.get("owner/repo#7")).toMatchObject({ running: false, rounds: [{ head: HEAD }] }));
    await first.stop();
  }

  it("can still be read by the author, whose terminal may have been told of it before", async () => {
    await endedUntold();
    const next = server();
    await next.resume();
    expect(next.spawned.lastSentTo(REVIEWER)).toBe(world.seed);
  });

  it("does not put its request in the place of what the author asked its reviewer afterwards", async () => {
    await endedUntold();
    const second = server();
    await second.resume();
    second.spawned.rememberSent(REVIEWER, "and why?");
    await second.stop();
    const third = server();
    await third.resume();
    expect(third.spawned.lastSentTo(REVIEWER)).toBe("and why?");
  });

  it("is read on the pull request when the reviewer has ended since, said once", async () => {
    await endedUntold(`REVIEW VERDICT: CHANGES REQUESTED (world.head ${HEAD})`);
    world.running.delete(REVIEWER);
    const second = server();
    await second.resume();
    await second.stop();
    world.authorAway = false;
    await server().resume();
    await told(1);
    expect(world.toAuthor[0]?.match(/--comments/g)).toHaveLength(1);
    expect(world.toAuthor[0]).not.toMatch(/waitForSessionReply/);
  });

  it("is counted, and awaited no more, before the pull request is looked at", async () => {
    const first = server();
    await first.ask("requestReview");
    [world.reply, world.isPrSlow] = [LGTM, true];
    await vi.waitFor(() => expect(JSON.parse(world.saved ?? "[]")).toMatchObject([{ rounds: [{ verdict: "lgtm" }], untold: { kind: "answered" } }]));
    // Claimed still, for the line about it is to be written.
    expect(first.loops.get("owner/repo#7")?.running).toBe(true);
    await first.stop();
    world.writes
      .map((state) => JSON.parse(state) as ReviewLoop[])
      .forEach(([loop]) => expect(loop?.awaited !== undefined && loop.rounds.length > 0).toBe(false));
    // The reviewer has answered something else since.
    [world.reply, world.isPrSlow] = ["Because.", false];
    const next = server();
    await next.resume();
    await told(1);
    expect(world.toAuthor[0]).toMatch(/round 1\/3.*Merge condition met/);
    expect(next.loops.get("owner/repo#7")?.rounds).toHaveLength(1);
  });

  it("is in the count when the review is ended while the pull request is looked at", async () => {
    const first = server();
    await first.ask("requestReview");
    [world.reply, world.isPrSlow] = [LGTM, true];
    await vi.waitFor(() => expect(first.loops.get("owner/repo#7")?.rounds).toHaveLength(1));
    expect(await first.ask("endReview")).toMatch(/after 1 rounds/);
  });

  it("has had its reviewer end already when the review is ended while the pull request is looked at", async () => {
    await endedUntold();
    world.running.delete(REVIEWER);
    world.isPrSlow = true;
    const next = server();
    await next.resume();
    expect(await next.ask("endReview")).toMatch(/after 1 rounds\. Its reviewer had ended already/);
  });

  it("is told as things are when the author's terminal is opened, not as they were when the server started", async () => {
    await endedUntold(`REVIEW VERDICT: CHANGES REQUESTED (world.head ${HEAD})`);
    await server().resume();
    await aWhile();
    world.running.delete(REVIEWER);
    world.authorAway = false;
    await told(1);
    expect(world.toAuthor[0]).toMatch(/--comments/);
    expect(world.toAuthor[0]).not.toMatch(/waitForSessionReply/);
  });

  it("names no cell to look at when the reviewer that did not answer has ended since", async () => {
    [world.authorAway, world.isLate] = [true, true];
    const first = server();
    await first.ask("requestReview");
    await vi.waitFor(() => expect(first.loops.get("owner/repo#7")?.untold).toMatchObject({ kind: "unanswered" }));
    await first.stop();
    world.running.delete(REVIEWER);
    world.authorAway = false;
    await server().resume();
    await told(1);
    expect(world.toAuthor[0]).toMatch(/has ended since\. Call requestReview again without `reviewer`/);
    expect(world.toAuthor[0]).not.toMatch(/its cell/);
  });

  it("is told by the next server when a dialog kept it from the author all the time", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    [world.authorHeld, world.reply] = [true, LGTM];
    const first = server();
    await first.ask("requestReview");
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledTimes(1), { timeout: 20_000 });
    await first.stop();
    world.authorHeld = false;
    await server().resume();
    await told(1);
  });

  it("is told once, when the author could not be told before the server stopped", async () => {
    await endedUntold();
    expect(world.toAuthor).toEqual([]);
    const next = server();
    await next.resume();
    world.authorAway = false;
    await told(1);
    expect(world.toAuthor[0]).toMatch(/round 1\/3/);
    await vi.waitFor(() => expect(next.loops.get("owner/repo#7")).not.toHaveProperty("untold"));
    await next.stop();
    await server().resume();
    await aWhile();
    expect(world.toAuthor).toHaveLength(1);
  });

  it("is not told any more once the next round is under way", async () => {
    await endedUntold();
    const next = server();
    await next.resume();
    world.head = NEXT;
    world.reply = null;
    expect(await next.ask("requestReview")).toMatch(/Round 2 of/);
    await next.stop();
    world.authorAway = false;
    const third = server();
    await third.resume();
    await aWhile();
    expect(world.toAuthor).toEqual([]);
    expect(third.loops.get("owner/repo#7")).toMatchObject({ running: true, rounds: [{ head: HEAD, verdict: "lgtm" }], launches: 2 });
  });
});
