// @vitest-environment node
// A review over a restart of the server (#4308): both agents go on in tmux, and the author waits for a line only the
// server can type. Each test runs two servers, one after the other, on one saved file.
import type { Express } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TurnSnapshot } from "../../../common/turnCorrelation.js";
import { SESSION_HEADER } from "../../../server/backends/files/presentPathRoot.js";
import { mountReviewLoopRoutes, type ReviewLoopRouteDeps } from "../../../server/routes/review-loop-routes.js";
import { keepReviewLoops } from "../../../server/routes/review-loops-kept.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { InputBlockedError } from "../../../server/backends/remoteHost/terminalInput.js";
import { createSpawnedSessions, type SpawnedSessions } from "../../../server/session/spawned-sessions.js";

const AUTHOR = "0b7d2c1e-1111-4222-8333-944455556666";
const REVIEWER = "1c8e3d2f-2222-4333-8444-a55566667777";
const HEAD = "a".repeat(40);
const NEXT = "b".repeat(40);
const TARGET = { repo: "owner/repo", pr: 7 };
const LGTM = `REVIEW VERDICT: LGTM (head ${HEAD})`;
const RETRY_MS = 2;
type Handler = (req: { body: unknown; get: (name: string) => string | undefined }, res: { json: (body: { message: string }) => void }) => unknown;

let saved: string | null;
let running: Set<string>;
let seed: string;
let reply: string | null;
let head: string;
let toAuthor: string[];
let authorAway: boolean;
let isSettled: boolean;
let dropped: ReviewLoop[];
let closed: string[];
/** What is no longer to be given a cell by itself. */
let retired: string[];
/** Runs while the reviewer is being typed to. */
let asTyped: () => void;
/** GitHub takes its time. */
let isPrSlow: boolean;
/** Sessions somebody opened again after the first server stopped. */
let reopened: Set<string>;
/** A dialog is open in the author's terminal all the time. */
let authorHeld: boolean;
let unreadable: boolean;
/** The reviewer takes its time to be ready for its first request. */
let isSeedLate: boolean;
let typeSeed: () => void;
/** The wait for an answer ends at once. */
let isLate: boolean;
/** The replies of before take their time to be read. */
let isReadSlow: boolean;
/** Every state of the file. */
let writes: string[];
let readFrom: (string | undefined)[];
let servers: Server[];
let clockMs = 0;

interface Server {
  ask: (tool: string, more?: object) => Promise<string>;
  resume: () => Promise<void>;
  isSettling: () => boolean;
  openedAnew: (session: string) => void;
  stop: () => Promise<void>;
  loops: Map<string, ReviewLoop>;
  spawned: SpawnedSessions;
  adopted: string[];
}

const turn = async (): Promise<TurnSnapshot> => (reply === null ? { prompt: null, reply: null } : { prompt: seed, reply });

function server(): Server {
  let isUp = true;
  // One that has stopped does nothing more, whatever it was waiting for.
  const whileUp = async <T>(value: T): Promise<T> => (isUp ? value : new Promise<T>(() => undefined));
  const kept = keepReviewLoops({
    read: async () => (saved === null ? null : (JSON.parse(saved) as unknown)),
    write: async (records) => {
      if (!isUp) return;
      saved = JSON.stringify(records);
      writes.push(saved);
    },
  });
  const sessions = createSpawnedSessions();
  const spawned: SpawnedSessions = {
    ...sessions,
    rememberSent: (session, text) => {
      sessions.rememberSent(session, text);
      kept.noteSent(session, text);
    },
  };
  const adopted: string[] = [];
  const routes: Record<string, Handler> = {};
  const deps: ReviewLoopRouteDeps = {
    spawned,
    send: async (session, text, options) => {
      await whileUp(null);
      if (await options.blocked?.()) throw new InputBlockedError();
      if (session === AUTHOR) toAuthor.push(text);
      else {
        asTyped();
        seed = text;
      }
    },
    openQuestion: async () => whileUp(null),
    permissionPending: (session) => session === AUTHOR && authorHeld,
    holdMark: () => "",
    textLeft: () => false,
    turnReader: () => (unreadable ? "Cannot be read." : turn),
    savedTurnReader: (session, _agent, dir) => {
      readFrom.push(dir);
      return async () => {
        if (await whileUp(isReadSlow)) return new Promise(() => undefined);
        return session === REVIEWER ? turn() : { prompt: null, reply: null };
      };
    },
    runsOn: (session) => running.has(session) && !reopened.has(session),
    retireReviewer: (session) => retired.push(session),
    dirOf: (session) => `/dir/of/${session}`,
    sleep: async (ms) => {
      await new Promise((resolve) => setTimeout(resolve, Math.min(ms, RETRY_MS)));
      await whileUp(null);
    },
    now: () => {
      if (isLate) clockMs += 3_600_000;
      return clockMs;
    },
    nonce: () => "nonce000",
    loops: kept.loops,
    saveLoops: kept.save,
    restoreLoops: kept.restore,
    isSettled: async () => isSettled,
    adoptReviewer: ({ reviewer }) => adopted.push(reviewer),
    settingsOf: async () => ({ reviewer: "codex", maxRounds: 3, requiredLgtm: 1, skill: "s" }),
    prState: async () => (isPrSlow ? new Promise(() => undefined) : { open: true, head, ci: "passing" }),
    isRunning: (session) => running.has(session),
    runsUnopened: (session) => session === AUTHOR && authorAway,
    agentOf: (session) => (running.has(session) ? "codex" : undefined),
    close: async (session) => {
      closed.push(session);
      return true;
    },
    workspaces: {
      adopt: ({ clone }) => adopted.push(clone ?? ""),
      start: async (spec) => {
        seed = spec.seed;
        spawned.recordSpawn(REVIEWER, AUTHOR);
        typeSeed = spec.onSeedSent;
        if (!isSeedLate) typeSeed();
        running.add(REVIEWER);
        return { session: REVIEWER, workspace: "/review/7", clone: "/src/repo" };
      },
      move: async () => null,
      drop: async (loop) => {
        dropped.push(loop);
      },
    },
  };
  const app = { post: (path: string, handler: Handler) => (routes[path] = handler) } as unknown as Express;
  const { resume, isSettling, openedAnew } = mountReviewLoopRoutes(app, deps);
  const started: Server = {
    loops: kept.loops,
    spawned,
    adopted,
    resume,
    isSettling,
    openedAnew,
    ask: async (tool, more = {}) => {
      let message = "";
      await routes[`/api/plugin/${tool}`]?.(
        { body: { ...TARGET, ...more }, get: (name) => (name === SESSION_HEADER ? AUTHOR : undefined) },
        { json: (body) => (message = body.message) },
      );
      return message;
    },
    stop: async () => {
      await kept.idle();
      isUp = false;
    },
  };
  servers.push(started);
  return started;
}

const told = (count: number): Promise<void> => vi.waitFor(() => expect(toAuthor).toHaveLength(count));
const aWhile = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 40));

/** The first server has started round 1, and stopped with it. */
async function stoppedInRound1(): Promise<void> {
  const first = server();
  expect(await first.ask("requestReview")).toMatch(/Round 1 of/);
  await first.stop();
}

beforeEach(() => {
  [saved, seed, reply, head, authorAway, isSettled, authorHeld] = [null, "", null, HEAD, false, true, false];
  clockMs = 0;
  [unreadable, isReadSlow, isSeedLate, isLate, writes] = [false, false, false, false, []];
  [retired, asTyped, isPrSlow] = [[], () => undefined, false];
  [reopened, readFrom] = [new Set(), []];
  [toAuthor, dropped, closed, servers] = [[], [], [], []];
  running = new Set([AUTHOR]);
});

afterEach(() => Promise.all(servers.map(({ stop }) => stop())));

describe("a round that was under way when the server stopped", () => {
  it("is waited for again, and its author told", async () => {
    await stoppedInRound1();
    const next = server();
    await next.resume();
    await aWhile();
    expect(toAuthor).toEqual([]);
    reply = LGTM;
    await told(1);
    expect(toAuthor[0]).toMatch(/round 1\/3.*Merge condition met/);
    expect(next.adopted).toEqual(["/src/repo", REVIEWER]);
    expect(next.spawned.parentOf(REVIEWER)).toBe(AUTHOR);
    expect(next.spawned.lastSentTo(REVIEWER)).toBe(seed);
    expect(readFrom).toEqual([`/dir/of/${REVIEWER}`]);
  });

  it("cannot be asked for beside itself", async () => {
    await stoppedInRound1();
    const next = server();
    await next.resume();
    expect(await next.ask("requestReview")).toMatch(/Round 1 of owner\/repo#7 is still running/);
  });

  it("takes the answer of a reviewer that has ended meanwhile", async () => {
    await stoppedInRound1();
    running.delete(REVIEWER);
    reply = LGTM;
    await server().resume();
    await told(1);
    expect(toAuthor[0]).toMatch(/Merge condition met/);
  });

  it("takes that answer also when one more server stopped while it was looking for it", async () => {
    await stoppedInRound1();
    running.delete(REVIEWER);
    [reply, isReadSlow] = [LGTM, true];
    const second = server();
    await second.resume();
    expect(await second.ask("requestReview")).toMatch(/still running/);
    await second.stop();
    isReadSlow = false;
    await server().resume();
    await told(1);
    expect(toAuthor[0]).toMatch(/Merge condition met/);
  });

  it("can be ended while that answer is looked for", async () => {
    await stoppedInRound1();
    running.delete(REVIEWER);
    isReadSlow = true;
    const next = server();
    await next.resume();
    expect(await next.ask("endReview")).toMatch(/Its reviewer had ended already/);
  });

  it("is saved together with what the author sent for it", async () => {
    await stoppedInRound1();
    const states = writes.map((state) => JSON.parse(state) as ReviewLoop[]).filter((loops) => loops.some(({ awaited }) => awaited));
    expect(states.length).toBeGreaterThan(0);
    states.flat().forEach((loop) => expect(loop.lastSent).toBe(loop.awaited?.sent));
  });

  it("does not send the author to a reviewer that has ended for its review", async () => {
    await stoppedInRound1();
    running.delete(REVIEWER);
    reply = `REVIEW VERDICT: CHANGES REQUESTED (head ${HEAD})`;
    await server().resume();
    await told(1);
    expect(toAuthor[0]).toMatch(/gh pr view 7 .*--comments/);
  });

  it("leaves alone whoever opened the reviewer's session again, and has another one started", async () => {
    await stoppedInRound1();
    reopened.add(REVIEWER);
    const next = server();
    await next.resume();
    await told(1);
    expect(toAuthor[0]).toMatch(/no longer running/);
    expect(next.spawned.parentOf(REVIEWER)).toBeUndefined();
    expect(await next.ask("requestReview", { reviewer: REVIEWER })).not.toMatch(/Round 1 of .* was sent/);
    expect(await next.ask("endReview")).toMatch(/Its reviewer had ended already/);
    expect(retired).toEqual([REVIEWER]);
    // The worktree is what they work in now.
    expect([dropped, closed]).toEqual([[], []]);
    expect(await next.ask("requestReview")).toMatch(/Round 1 of/);
  });

  it("leaves what they work in when its author has ended too", async () => {
    await stoppedInRound1();
    reopened.add(REVIEWER);
    running.delete(AUTHOR);
    const next = server();
    await next.resume();
    await aWhile();
    // Asked to drop no worktree at all.
    expect([next.loops.size, dropped.map(({ workspace }) => workspace), closed]).toEqual([0, [null], []]);
  });

  it("ends with its author also when somebody has opened that session again", async () => {
    await stoppedInRound1();
    reopened.add(AUTHOR);
    reply = LGTM;
    const next = server();
    await next.resume();
    await vi.waitFor(() => expect(closed).toEqual([REVIEWER]));
    await aWhile();
    expect([next.loops.size, toAuthor]).toEqual([0, []]);
  });

  it("was none when the server stopped before it had typed the request", async () => {
    isSeedLate = true;
    await stoppedInRound1();
    const next = server();
    await next.resume();
    await told(1);
    expect(toAuthor[0]).toMatch(/round 1 did not finish and was not counted\. Call requestReview again without `reviewer`/);
    await vi.waitFor(() => expect(closed).toEqual([REVIEWER]));
    expect(dropped.map(({ workspace }) => workspace)).toEqual(["/review/7"]);
    expect(await next.ask("requestReview")).toMatch(/Round 1 of/);
  });

  it("is one once the request was typed, also when that was after the start", async () => {
    isSeedLate = true;
    const first = server();
    await first.ask("requestReview");
    typeSeed();
    await first.stop();
    const next = server();
    await next.resume();
    reply = LGTM;
    await told(1);
    expect(toAuthor[0]).toMatch(/Merge condition met/);
    expect(closed).toEqual([]);
  });

  it("still leaves it alone after one more restart, with nothing left to tell", async () => {
    reply = LGTM;
    const first = server();
    await first.ask("requestReview");
    await told(1);
    await vi.waitFor(() => expect(first.loops.get("owner/repo#7")).not.toHaveProperty("untold"));
    await first.stop();
    reopened.add(REVIEWER);
    const second = server();
    await second.resume();
    await second.stop();
    // To the third server it looks like one that runs on from before.
    reopened.clear();
    const third = server();
    await third.resume();
    expect(await third.ask("endReview")).toMatch(/Its reviewer had ended already/);
    expect(closed).toEqual([]);
  });

  it("closes one started in the place of an ended one also when no round comes of it", async () => {
    await stoppedInRound1();
    running.delete(REVIEWER);
    const next = server();
    await next.resume();
    await told(1);
    unreadable = true;
    expect(await next.ask("requestReview")).toMatch(/Cannot be read\. The reviewer was closed/);
    expect(closed).toEqual([REVIEWER]);
  });

  it("closes the one that is started in the place of an ended one", async () => {
    await stoppedInRound1();
    running.delete(REVIEWER);
    const next = server();
    await next.resume();
    await told(1);
    await next.ask("requestReview");
    expect(await next.ask("endReview")).toMatch(/Ended the review/);
    expect(closed).toEqual([REVIEWER]);
  });

  it("says so when its reviewer ended without one, and has another started at the next request", async () => {
    await stoppedInRound1();
    running.delete(REVIEWER);
    const next = server();
    await next.resume();
    await told(1);
    expect(toAuthor[0]).toMatch(/no longer running, so round 1 did not finish/);
    expect(await next.ask("requestReview")).toMatch(/Round 1 of/);
  });

  it("goes with its reviewer and worktree when its author has ended", async () => {
    await stoppedInRound1();
    running.delete(AUTHOR);
    const next = server();
    await next.resume();
    await vi.waitFor(() => expect(dropped).toHaveLength(1));
    expect(closed).toEqual([REVIEWER]);
    expect(next.loops.size).toBe(0);
    await next.stop();
    expect(saved).toBe("[]");
  });

  it("is not touched before it is known which sessions run", async () => {
    await stoppedInRound1();
    isSettled = false;
    const next = server();
    const resumed = next.resume();
    await aWhile();
    expect(await next.ask("requestReview")).toMatch(/has just started/);
    expect(await next.ask("endReview")).toMatch(/has just started/);
    expect([next.isSettling(), next.adopted]).toEqual([true, []]);
    expect(next.loops.size).toBe(1);
    expect(closed).toEqual([]);
    isSettled = true;
    await resumed;
    expect(next.isSettling()).toBe(false);
    reply = LGTM;
    await told(1);
  });
});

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
    reply = LGTM;
    await vi.waitFor(() => expect(closed).toEqual([REVIEWER]));
    await aWhile();
    expect([next.loops.size, toAuthor, next.spawned.parentOf(REVIEWER)]).toEqual([0, [], undefined]);
  });

  it("is no reviewer any more when it was one: not addressed, not closed, and given no cell", async () => {
    const next = await goesOn();
    next.openedAnew(REVIEWER);
    await told(1);
    expect(toAuthor[0]).toMatch(/Call requestReview again without `reviewer`/);
    expect([next.spawned.parentOf(REVIEWER), next.spawned.lastSentTo(REVIEWER), retired]).toEqual([undefined, undefined, [REVIEWER]]);
    expect(await next.ask("requestReview", { reviewer: REVIEWER })).not.toMatch(/was sent/);
    expect(await next.ask("endReview")).toMatch(/Its reviewer had ended already/);
    expect([closed, dropped]).toEqual([[], []]);
  });

  it("gets no round that was being typed as it was opened", async () => {
    reply = LGTM;
    const next = await goesOn();
    await told(1);
    head = NEXT;
    asTyped = () => next.openedAnew(REVIEWER);
    expect(await next.ask("requestReview")).toMatch(/no result will come/);
    expect(next.loops.get("owner/repo#7")).toMatchObject({ running: false, reviewer: "", launches: 1 });
  });

  it("changes nothing for a review that was asked for here", async () => {
    const only = server();
    await only.ask("requestReview");
    only.openedAnew(REVIEWER);
    only.openedAnew(AUTHOR);
    reply = LGTM;
    await told(1);
    expect(only.loops.get("owner/repo#7")?.reviewer).toBe(REVIEWER);
  });
});

it("tells an author who named its reviewer to go on without one when that ended before a restart", async () => {
  authorAway = true;
  running.add(REVIEWER);
  const first = server();
  first.spawned.recordSpawn(REVIEWER, AUTHOR);
  await first.ask("requestReview", { reviewer: REVIEWER });
  running.delete(REVIEWER);
  await vi.waitFor(() => expect(first.loops.get("owner/repo#7")?.untold).toEqual({ kind: "gone" }));
  await first.stop();
  authorAway = false;
  await server().resume();
  await told(1);
  expect(toAuthor[0]).toMatch(/Call requestReview again without `reviewer`/);
  // Its session was one the author started, with a cell of its own.
  expect(retired).toEqual([]);
});

describe("a round that had ended", () => {
  async function endedUntold(answer = LGTM): Promise<void> {
    [authorAway, reply] = [true, answer];
    const first = server();
    await first.ask("requestReview");
    await vi.waitFor(() => expect(first.loops.get("owner/repo#7")).toMatchObject({ running: false, rounds: [{ head: HEAD }] }));
    await first.stop();
  }

  it("can still be read by the author, whose terminal may have been told of it before", async () => {
    await endedUntold();
    const next = server();
    await next.resume();
    expect(next.spawned.lastSentTo(REVIEWER)).toBe(seed);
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
    await endedUntold(`REVIEW VERDICT: CHANGES REQUESTED (head ${HEAD})`);
    running.delete(REVIEWER);
    const second = server();
    await second.resume();
    await second.stop();
    authorAway = false;
    await server().resume();
    await told(1);
    expect(toAuthor[0]?.match(/--comments/g)).toHaveLength(1);
    expect(toAuthor[0]).not.toMatch(/waitForSessionReply/);
  });

  it("is counted, and awaited no more, before the pull request is looked at", async () => {
    const first = server();
    await first.ask("requestReview");
    [reply, isPrSlow] = [LGTM, true];
    await vi.waitFor(() => expect(JSON.parse(saved ?? "[]")).toMatchObject([{ rounds: [{ verdict: "lgtm" }], untold: { kind: "answered" } }]));
    // Claimed still, for the line about it is to be written.
    expect(first.loops.get("owner/repo#7")?.running).toBe(true);
    await first.stop();
    writes.map((state) => JSON.parse(state) as ReviewLoop[]).forEach(([loop]) => expect(loop?.awaited !== undefined && loop.rounds.length > 0).toBe(false));
    // The reviewer has answered something else since.
    [reply, isPrSlow] = ["Because.", false];
    const next = server();
    await next.resume();
    await told(1);
    expect(toAuthor[0]).toMatch(/round 1\/3.*Merge condition met/);
    expect(next.loops.get("owner/repo#7")?.rounds).toHaveLength(1);
  });

  it("is in the count when the review is ended while the pull request is looked at", async () => {
    const first = server();
    await first.ask("requestReview");
    [reply, isPrSlow] = [LGTM, true];
    await vi.waitFor(() => expect(first.loops.get("owner/repo#7")?.rounds).toHaveLength(1));
    expect(await first.ask("endReview")).toMatch(/after 1 rounds/);
  });

  it("has had its reviewer end already when the review is ended while the pull request is looked at", async () => {
    await endedUntold();
    running.delete(REVIEWER);
    isPrSlow = true;
    const next = server();
    await next.resume();
    expect(await next.ask("endReview")).toMatch(/after 1 rounds\. Its reviewer had ended already/);
  });

  it("is told as things are when the author's terminal is opened, not as they were when the server started", async () => {
    await endedUntold(`REVIEW VERDICT: CHANGES REQUESTED (head ${HEAD})`);
    await server().resume();
    await aWhile();
    running.delete(REVIEWER);
    authorAway = false;
    await told(1);
    expect(toAuthor[0]).toMatch(/--comments/);
    expect(toAuthor[0]).not.toMatch(/waitForSessionReply/);
  });

  it("names no cell to look at when the reviewer that did not answer has ended since", async () => {
    [authorAway, isLate] = [true, true];
    const first = server();
    await first.ask("requestReview");
    await vi.waitFor(() => expect(first.loops.get("owner/repo#7")?.untold).toMatchObject({ kind: "unanswered" }));
    await first.stop();
    running.delete(REVIEWER);
    authorAway = false;
    await server().resume();
    await told(1);
    expect(toAuthor[0]).toMatch(/has ended since\. Call requestReview again without `reviewer`/);
    expect(toAuthor[0]).not.toMatch(/its cell/);
  });

  it("is told by the next server when a dialog kept it from the author all the time", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    [authorHeld, reply] = [true, LGTM];
    const first = server();
    await first.ask("requestReview");
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledTimes(1), { timeout: 20_000 });
    await first.stop();
    authorHeld = false;
    await server().resume();
    await told(1);
  });

  it("is told once, when the author could not be told before the server stopped", async () => {
    await endedUntold();
    expect(toAuthor).toEqual([]);
    const next = server();
    await next.resume();
    authorAway = false;
    await told(1);
    expect(toAuthor[0]).toMatch(/round 1\/3/);
    await vi.waitFor(() => expect(next.loops.get("owner/repo#7")).not.toHaveProperty("untold"));
    await next.stop();
    await server().resume();
    await aWhile();
    expect(toAuthor).toHaveLength(1);
  });

  it("is not told any more once the next round is under way", async () => {
    await endedUntold();
    const next = server();
    await next.resume();
    head = NEXT;
    reply = null;
    expect(await next.ask("requestReview")).toMatch(/Round 2 of/);
    await next.stop();
    authorAway = false;
    const third = server();
    await third.resume();
    await aWhile();
    expect(toAuthor).toEqual([]);
    expect(third.loops.get("owner/repo#7")).toMatchObject({ running: true, rounds: [{ head: HEAD, verdict: "lgtm" }], launches: 2 });
  });
});
