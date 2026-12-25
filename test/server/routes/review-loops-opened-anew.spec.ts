// @vitest-environment node
// Sessions of a review that went over a restart of the server (#4308), when somebody opens them again: whoever is in
// them then is not the agent the review names.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTHOR,
  aWhile,
  HEAD,
  LGTM,
  newWorld,
  NEXT,
  REVIEWER,
  server,
  stoppedInRound1,
  stopServers,
  told,
  world,
  type Server,
} from "../../support/restartedReviews.js";

import { endReviewsOf, type IssueSessionCloseDeps } from "../../../server/routes/issue-session-close.js";

const SECOND = "3e0a5f41-4444-4555-8666-c77788889999";
const THIRD = "4f1b6052-5555-4666-8777-d8889999aaaa";

beforeEach(newWorld);
afterEach(stopServers);

describe("a session of before that is opened anew once the review goes on", () => {
  async function goesOn(): Promise<Server> {
    await stoppedInRound1();
    const next = server();
    await next.resume();
    return next;
  }

  it("ends the review when it is the author's", async () => {
    const next = await goesOn();
    next.openedAnew(AUTHOR);
    world.reply = LGTM;
    await vi.waitFor(() => expect(world.closed).toEqual([REVIEWER]));
    await aWhile();
    expect([next.loops.size, world.toAuthor, next.spawned.parentOf(REVIEWER)]).toEqual([0, [], undefined]);
  });

  it("leaves the shell alone that is left of the reviewer when the author's is opened, and the worktree with it", async () => {
    const next = await goesOn();
    world.shells.add(REVIEWER);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    next.openedAnew(AUTHOR);
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith(expect.stringMatching(/was not closed: the user may be at work/)));
    expect([next.loops.size, world.closed, world.dropped]).toEqual([0, [], []]);
    logged.mockRestore();
  });

  it("is no reviewer any more when it was one: not addressed, not closed, and given no cell", async () => {
    const next = await goesOn();
    next.openedAnew(REVIEWER);
    await told(1);
    expect(world.toAuthor[0]).toMatch(/Call requestReview again without `reviewer`/);
    expect([next.spawned.parentOf(REVIEWER), next.spawned.lastSentTo(REVIEWER), world.retired]).toEqual([undefined, undefined, [REVIEWER]]);
    expect(await next.ask("requestReview", { reviewer: REVIEWER })).not.toMatch(/was sent/);
    expect(await next.ask("endReview")).toMatch(/Its reviewer had ended already/);
    expect([world.closed, world.dropped]).toEqual([[], []]);
  });

  it("gets no round that was being typed as it was opened", async () => {
    world.reply = LGTM;
    const next = await goesOn();
    await told(1);
    world.head = NEXT;
    world.asTyped = () => next.openedAnew(REVIEWER);
    expect(await next.ask("requestReview")).toMatch(/no result will come/);
    expect(next.loops.get("owner/repo#7")).toMatchObject({ running: false, reviewer: "", launches: 1 });
  });

  it("changes nothing for a review that was asked for here", async () => {
    const only = server();
    await only.ask("requestReview");
    only.openedAnew(REVIEWER);
    only.openedAnew(AUTHOR);
    world.reply = LGTM;
    await told(1);
    expect(only.loops.get("owner/repo#7")?.reviewer).toBe(REVIEWER);
  });

  it.each([
    ["the reviewer's", REVIEWER, [1, []]],
    ["the author's", AUTHOR, [0, [REVIEWER]]],
  ])("is a new one to the next server when it was opened on the one that was asked for the review: %s", async (_whose, session, left) => {
    const first = server();
    await first.ask("requestReview");
    first.openedAnew(session);
    await first.stop();
    const next = server();
    await next.resume();
    await aWhile();
    expect([next.loops.size, world.closed]).toEqual(left);
    expect(next.spawned.parentOf(REVIEWER)).toBeUndefined();
  });

  it("is the one that is asked from the next round on", async () => {
    world.reply = LGTM;
    const first = server();
    await first.ask("requestReview");
    await told(1);
    first.openedAnew(REVIEWER);
    world.head = NEXT;
    world.reply = null;
    expect(await first.ask("requestReview")).toMatch(/Round 2 of/);
    await first.stop();
    const next = server();
    await next.resume();
    expect(next.spawned.parentOf(REVIEWER)).toBe(AUTHOR);
  });

  it.each([
    ["a new reviewer", true],
    ["the one it has", false],
  ])("has not asked for the round its last agent was asking for on that server, of %s", async (_label, isGone) => {
    world.reply = LGTM;
    const first = server();
    await first.ask("requestReview");
    await told(1);
    if (isGone) world.running.delete(REVIEWER);
    world.reply = null;
    world.head = NEXT;
    world.asPrRead = () => {
      world.asPrRead = () => undefined;
      first.openedAnew(AUTHOR);
    };
    expect(await first.ask("requestReview")).toMatch(/Round 2 of/);
    await first.stop();
    const next = server();
    await next.resume();
    await aWhile();
    expect([next.loops.size, world.closed, world.toAuthor.length]).toEqual([0, [REVIEWER], 1]);
  });

  it("keeps an author that asked itself when the reviewer is opened anew meanwhile", async () => {
    world.reply = LGTM;
    const first = server();
    await first.ask("requestReview");
    await told(1);
    first.openedAnew(AUTHOR);
    world.reply = null;
    world.head = NEXT;
    world.asPrRead = () => {
      world.asPrRead = () => undefined;
      first.openedAnew(REVIEWER);
    };
    expect(await first.ask("requestReview")).toMatch(/Round 2 of/);
    await first.stop();
    const next = server();
    await next.resume();
    await aWhile();
    expect([next.loops.size, next.spawned.parentOf(REVIEWER), world.closed]).toEqual([1, undefined, []]);
  });

  it("is not addressed when it was started for the review here and another took its place", async () => {
    const next = await goesOn();
    next.openedAnew(REVIEWER);
    await told(1);
    world.reviewers = [SECOND, THIRD];
    world.reply = LGTM;
    await next.ask("requestReview");
    await told(2);
    world.running.delete(SECOND);
    world.head = NEXT;
    expect(await next.ask("requestReview")).toMatch(new RegExp(`Round 2 of .*${THIRD}`));
    next.openedAnew(SECOND);
    expect([next.spawned.parentOf(SECOND), next.spawned.lastSentTo(SECOND), next.spawned.parentOf(THIRD)]).toEqual([undefined, undefined, AUTHOR]);
  });

  it("is said to have ended when the review is ended while a round was on its way to it", async () => {
    world.reply = LGTM;
    const next = await goesOn();
    await told(1);
    world.head = NEXT;
    let ended = Promise.resolve("");
    world.asMoved = () => {
      next.openedAnew(REVIEWER);
      ended = next.ask("endReview");
    };
    await next.ask("requestReview");
    expect(await ended).toMatch(/Its reviewer had ended already/);
  });

  it.each([
    ["a new reviewer", {}],
    ["the one it names", { reviewer: REVIEWER }],
  ])("starts no review of its own for a request its last agent made of %s", async (_label, more) => {
    world.reply = LGTM;
    const next = await goesOn();
    await told(1);
    if (!("reviewer" in more)) next.openedAnew(REVIEWER);
    world.head = NEXT;
    world.asPrRead = () => next.openedAnew(AUTHOR);
    expect(await next.ask("requestReview", more)).toMatch(/ended meanwhile|did not start|not start/);
    expect(next.loops.size).toBe(0);
  });

  it("gets no first round either that was asked for while it was the old one", async () => {
    const next = await goesOn();
    await next.ask("endReview");
    world.asPrRead = () => next.openedAnew(REVIEWER);
    expect(await next.ask("requestReview", { reviewer: REVIEWER })).not.toMatch(/was sent/);
    expect(next.loops.size).toBe(0);
  });

  it("gets no cell of its own when it ended before anybody opened it", async () => {
    const next = await goesOn();
    world.running.delete(REVIEWER);
    await told(1);
    expect(world.retired).toEqual([REVIEWER]);
    world.reviewers = [SECOND];
    world.reply = LGTM;
    expect(await next.ask("requestReview")).toMatch(/Round 1 of/);
    await told(2);
    world.running.delete(SECOND);
    world.head = NEXT;
    expect(await next.ask("requestReview")).toMatch(/Round 2 of/);
    expect(world.retired).toContain(SECOND);
  });

  it("is no reviewer any more either when it was started for the review here", async () => {
    const next = await goesOn();
    next.openedAnew(REVIEWER);
    await told(1);
    world.reviewers = [SECOND];
    expect(await next.ask("requestReview")).toMatch(/Round 1 of/);
    next.openedAnew(SECOND);
    await told(2);
    expect(await next.ask("endReview")).toMatch(/Its reviewer had ended already/);
    expect([world.closed, next.spawned.parentOf(SECOND)]).toEqual([[], undefined]);
  });

  it("keeps its files when it is opened while they are being moved to the next head", async () => {
    world.reply = LGTM;
    const next = await goesOn();
    await told(1);
    world.head = NEXT;
    world.asMoved = () => next.openedAnew(REVIEWER);
    expect(await next.ask("requestReview")).toMatch(/wanted no more/);
    expect(next.loops.get("owner/repo#7")).toMatchObject({ running: false, reviewer: "" });
  });

  it("is not addressed by the author after the review was ended either", async () => {
    const next = await goesOn();
    await next.ask("endReview");
    expect(next.spawned.parentOf(REVIEWER)).toBe(AUTHOR);
    next.openedAnew(REVIEWER);
    expect([next.spawned.parentOf(REVIEWER), next.spawned.lastSentTo(REVIEWER)]).toEqual([undefined, undefined]);
  });

  it("is not addressed by the author when another reviewer had taken its place", async () => {
    const next = await goesOn();
    world.running.delete(REVIEWER);
    await told(1);
    world.reviewers = [SECOND];
    expect(await next.ask("requestReview")).toMatch(/Round 1 of/);
    next.openedAnew(REVIEWER);
    expect([next.spawned.parentOf(REVIEWER), next.spawned.parentOf(SECOND)]).toEqual([undefined, AUTHOR]);
    expect(next.loops.get("owner/repo#7")?.reviewer).toBe(SECOND);
  });

  it.each([
    ["once it is at work", false],
    ["while it is starting", true],
  ])("leaves alone what the user has beside a reviewer started here when the author's is opened %s", async (_when, isStarting) => {
    const next = await goesOn();
    next.openedAnew(REVIEWER);
    await told(1);
    world.reviewers = [SECOND];
    world.beside.add(SECOND);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    if (isStarting) world.asStarting = () => next.openedAnew(AUTHOR);
    expect(await next.ask("requestReview")).toMatch(isStarting ? /could not be closed/ : /Round 1 of/);
    if (!isStarting) next.openedAnew(AUTHOR);
    await aWhile();
    logged.mockRestore();
    expect([world.closed, next.loops.size]).toEqual([[], 0]);
  });

  it("is addressed as before in a review it was given to here once its own had ended", async () => {
    const next = await goesOn();
    world.shells.add(REVIEWER);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await next.ask("endReview")).toMatch(/could not be closed/);
    logged.mockRestore();
    expect(await next.ask("requestReview", { pr: 8, reviewer: REVIEWER })).toMatch(/Round 1 of owner\/repo#8/);
    const sent = next.spawned.lastSentTo(REVIEWER);
    next.openedAnew(AUTHOR);
    next.openedAnew(REVIEWER);
    expect([next.spawned.parentOf(REVIEWER), next.spawned.lastSentTo(REVIEWER), sent === undefined]).toEqual([AUTHOR, sent, false]);
    await next.ask("endReview", { pr: 8 });
    next.openedAnew(REVIEWER);
    expect(next.spawned.parentOf(REVIEWER)).toBeUndefined();
  });

  it("is not closed when it is opened while its review waits to end it", async () => {
    const next = await goesOn();
    const end = next.ask("endReview");
    next.openedAnew(REVIEWER);
    await end;
    expect([world.closed, world.dropped.map(({ workspace }) => workspace)]).toEqual([[], [null]]);
  });

  it.each([
    ["the reviewer's", REVIEWER, /Call requestReview again without `reviewer`/],
    ["the author's", AUTHOR, null],
  ])("is still a new one to the server after next, when %s was opened before it was known who runs", async (_whose, session, line) => {
    await stoppedInRound1();
    world.isSettled = false;
    const second = server();
    void second.resume();
    await aWhile();
    second.openedAnew(session);
    await second.stop();
    world.isSettled = true;
    const third = server();
    await third.resume();
    await aWhile();
    expect(world.toAuthor.map((text) => line?.test(text))).toEqual(line === null ? [] : [true]);
    expect([third.loops.size, world.closed]).toEqual(line === null ? [0, [REVIEWER]] : [1, []]);
  });

  it("is noticed also when a page was faster than the file", async () => {
    await stoppedInRound1();
    world.reopened.add(AUTHOR);
    world.isSettled = false;
    const second = server();
    void second.resume();
    await vi.waitFor(() => expect(JSON.parse(world.saved ?? "[]")).toMatchObject([{ openedAnew: [AUTHOR] }]));
  });
});

it("writes the author's line anew when the reviewer ends while it waits for its turn at the terminal", async () => {
  await stoppedInRound1();
  const next = server();
  await next.resume();
  world.asOffered = () => next.openedAnew(REVIEWER);
  world.reply = `REVIEW VERDICT: CHANGES REQUESTED (head ${HEAD})`;
  await told(1);
  expect(world.toAuthor[0]).toMatch(/--comments/);
  expect(world.toAuthor[0]).not.toMatch(/waitForSessionReply/);
});

it("looks whether a reviewer with no terminal here still runs before it speaks of it, or sends to it", async () => {
  await stoppedInRound1();
  const next = server();
  await next.resume();
  world.asPrRead = () => void world.endedUnseen.add(REVIEWER);
  world.reply = `REVIEW VERDICT: CHANGES REQUESTED (head ${HEAD})`;
  await told(1);
  expect(world.toAuthor[0]).toMatch(/--comments/);
  world.asPrRead = () => undefined;
  world.running.add(REVIEWER);
  world.endedUnseen.add(REVIEWER);
  world.reviewers = [SECOND];
  world.head = NEXT;
  expect(await next.ask("requestReview")).toMatch(new RegExp(`Round 2 of .*${SECOND}`));
});

it("says and does nothing about a reviewer while it cannot be told whether it runs", async () => {
  await stoppedInRound1();
  const next = server();
  await next.resume();
  world.endedUnseen.add(REVIEWER);
  world.isTmuxSilent = true;
  world.reply = LGTM;
  await aWhile();
  expect(world.toAuthor).toEqual([]);
  world.head = NEXT;
  expect(await next.ask("requestReview", { reviewer: REVIEWER })).toMatch(/cannot be told now/);
  expect(await next.ask("requestReview")).toMatch(/cannot be told now/);
  world.isTmuxSilent = false;
  await told(1);
  expect(world.toAuthor[0]).toMatch(/\(ended\)/);
});

it("needs no answer of tmux about a reviewer that has a terminal here", async () => {
  await stoppedInRound1();
  const next = server();
  await next.resume();
  world.isTmuxSilent = true;
  world.reply = LGTM;
  await told(1);
  expect(world.toAuthor[0]).toMatch(/Merge condition met/);
});

it("leaves alone what the user has beside a reviewer that starts while its author's issue is gone on with", async () => {
  const only = server();
  await only.resume();
  world.beside.add(REVIEWER);
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const ends: Promise<void>[] = [];
  world.asStarting = () => ends.push(endReviewsOf({ loops: only.loops } as unknown as IssueSessionCloseDeps, AUTHOR));
  expect(await only.ask("requestReview")).toMatch(/could not be closed/);
  await Promise.all(ends);
  logged.mockRestore();
  expect([ends.length, only.loops.size, world.closed, world.dropped]).toEqual([1, 0, [], []]);
});

it("still knows for the next server of an author opened after both of two requests that overlapped", async () => {
  const only = server();
  await only.resume();
  world.reply = LGTM;
  await only.ask("requestReview");
  await told(1);
  only.openedAnew(AUTHOR);
  world.asPrRead = async () => {
    world.asPrRead = () => undefined;
    world.head = NEXT;
    expect(await only.ask("requestReview")).toMatch(/Round 2 of/);
    only.openedAnew(AUTHOR);
    world.reply = "No verdict.";
    await told(2);
    await aWhile();
  };
  expect(await only.ask("requestReview")).toMatch(/Round 3 of/);
  await vi.waitFor(() => expect(JSON.parse(world.saved ?? "[]")).toMatchObject([{ launches: 3, openedAnew: [AUTHOR] }]));
});

describe("a session that was opened again just before the server stopped, so that no file says it", () => {
  const A_MINUTE_MS = 60_000;

  it("is no reviewer any more", async () => {
    await stoppedInRound1();
    world.madeAt.set(REVIEWER, Date.now() + A_MINUTE_MS);
    const next = server();
    await next.resume();
    await told(1);
    expect(world.toAuthor[0]).toMatch(/Call requestReview again without `reviewer`/);
    await next.ask("endReview");
    expect([world.closed, next.spawned.parentOf(REVIEWER)]).toEqual([[], undefined]);
  });

  it("is no author any more", async () => {
    await stoppedInRound1();
    world.madeAt.set(AUTHOR, Date.now() + A_MINUTE_MS);
    const next = server();
    await next.resume();
    await vi.waitFor(() => expect(world.closed).toEqual([REVIEWER]));
    expect([next.loops.size, world.toAuthor]).toEqual([0, []]);
  });

  it("is told from one that was made before, and the review is saved as of now again", async () => {
    await stoppedInRound1();
    world.saved = JSON.stringify(JSON.parse(world.saved ?? "[]").map((loop: object) => ({ ...loop, savedAt: 2000 })));
    [AUTHOR, REVIEWER].forEach((session) => world.madeAt.set(session, 1000));
    const next = server();
    await next.resume();
    world.reply = LGTM;
    await told(1);
    expect(world.toAuthor[0]).toMatch(/LGTM/);
    await vi.waitFor(() => expect(JSON.parse(world.saved ?? "[]")[0].savedAt).toBeGreaterThan(2000));
  });
});

it("ends the review of an author that is gone only for a request that is not refused", async () => {
  await stoppedInRound1();
  const next = server();
  await next.resume();
  Object.assign(next.loops.get("owner/repo#7") ?? {}, { author: THIRD });
  expect(await next.ask("requestReview", { reviewer: SECOND })).not.toMatch(/was sent/);
  await aWhile();
  expect([next.loops.size, world.closed]).toEqual([1, []]);
  expect(await next.ask("requestReview", { reviewer: REVIEWER })).toMatch(/Round 1 of/);
  expect(next.loops.get("owner/repo#7")?.author).toBe(AUTHOR);
});

it("says nothing about a reviewer when tmux falls silent after it was looked for", async () => {
  await stoppedInRound1();
  const next = server();
  await next.resume();
  // It runs with no terminal here, and is seen to.
  world.isUnopened = true;
  world.asCleared = () => (world.isTmuxSilent = true);
  world.reply = LGTM;
  await aWhile();
  expect(world.toAuthor).toEqual([]);
  world.asCleared = () => (world.isTmuxSilent = false);
  await told(1);
});

it.each([
  ["while it is being closed", true, /could not be closed: the user may be at work.*Ask the user/],
  ["before its turn to be closed", false, /Its reviewer had ended already/],
])("names a reviewer whose session is opened %s, and does not say it was closed", async (_when, isClosing, says) => {
  await stoppedInRound1();
  const next = server();
  await next.resume();
  const open = (): void => {
    world.shells.add(REVIEWER);
    next.openedAnew(REVIEWER);
  };
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  if (isClosing) world.asClosing = open;
  const ending = next.ask("endReview");
  if (!isClosing) open();
  const message = await ending;
  expect(message).toMatch(says);
  expect(message.includes(REVIEWER)).toBe(isClosing);
  expect([world.closed, world.dropped.filter(({ workspace }) => workspace !== null)]).toEqual([[], []]);
  logged.mockRestore();
});

it("sends the author to no dialog of a reviewer while it cannot be told whether it runs", async () => {
  world.reviewerHeld = true;
  await stoppedInRound1();
  const before = world.toAuthor.length;
  [world.isTmuxSilent, world.endedUnseen] = [true, new Set([REVIEWER])];
  const next = server();
  await next.resume();
  await aWhile();
  expect(world.toAuthor).toHaveLength(before);
  world.endedUnseen.clear();
  world.isTmuxSilent = false;
  await told(before + 1);
  expect(world.toAuthor.at(-1)).toMatch(/round 1 is paused/);
});

it("does not send the author to the cell of a reviewer it names that has ended", async () => {
  world.reply = LGTM;
  await stoppedInRound1();
  const next = server();
  await next.resume();
  await told(1);
  world.head = NEXT;
  world.endedUnseen.add(REVIEWER);
  const refused = await next.ask("requestReview", { reviewer: REVIEWER });
  expect(refused).toMatch(/is not running here/);
  expect(refused).not.toMatch(/open its cell/);
});

it("speaks of no start that the server before was making", async () => {
  world.reply = LGTM;
  await stoppedInRound1();
  world.saved = JSON.stringify([{ ...JSON.parse(world.saved ?? "[]")[0], awaited: undefined, reviewer: "", workspace: null, seedDue: true }]);
  const next = server();
  await next.resume();
  expect(await next.ask("endReview")).toMatch(/Its reviewer had ended already/);
});

it("refuses the next round, while the last is being described, with that one's number", async () => {
  await stoppedInRound1();
  const next = server();
  await next.resume();
  const loop = next.loops.get("owner/repo#7");
  Object.assign(loop ?? {}, { rounds: [{ head: HEAD, verdict: "lgtm" }], describing: true });
  expect(await next.ask("requestReview")).toMatch(/Round 1 of owner\/repo#7 has just ended/);
});
