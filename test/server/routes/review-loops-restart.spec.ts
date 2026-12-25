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
let servers: Server[];

interface Server {
  ask: (tool: string) => Promise<string>;
  resume: () => Promise<void>;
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
      if (isUp) saved = JSON.stringify(records);
    },
  });
  const spawned = createSpawnedSessions();
  const adopted: string[] = [];
  const routes: Record<string, Handler> = {};
  const deps: ReviewLoopRouteDeps = {
    spawned,
    send: async (session, text) => {
      await whileUp(null);
      if (session === AUTHOR) toAuthor.push(text);
      else seed = text;
    },
    openQuestion: async () => whileUp(null),
    permissionPending: () => false,
    holdMark: () => "",
    textLeft: () => false,
    turnReader: () => turn,
    savedTurnReader: () => turn,
    sleep: async (ms) => {
      await new Promise((resolve) => setTimeout(resolve, Math.min(ms, RETRY_MS)));
      await whileUp(null);
    },
    now: () => 0,
    nonce: () => "nonce000",
    loops: kept.loops,
    saveLoops: kept.save,
    restoreLoops: kept.restore,
    isSettled: async () => isSettled,
    adoptReviewer: ({ reviewer }) => adopted.push(reviewer),
    settingsOf: async () => ({ reviewer: "codex", maxRounds: 3, requiredLgtm: 1, skill: "s" }),
    prState: async () => ({ open: true, head, ci: "passing" }),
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
  const resume = mountReviewLoopRoutes(app, deps);
  const started: Server = {
    loops: kept.loops,
    spawned,
    adopted,
    resume,
    ask: async (tool) => {
      let message = "";
      await routes[`/api/plugin/${tool}`]?.(
        { body: TARGET, get: (name) => (name === SESSION_HEADER ? AUTHOR : undefined) },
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
  [saved, seed, reply, head, authorAway, isSettled] = [null, "", null, HEAD, false, true];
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
    expect(next.loops.size).toBe(1);
    expect(closed).toEqual([]);
    isSettled = true;
    await resumed;
    reply = LGTM;
    await told(1);
  });

  it("is not gone on with when it was ended before that was known", async () => {
    await stoppedInRound1();
    isSettled = false;
    const next = server();
    const resumed = next.resume();
    await aWhile();
    expect(await next.ask("endReview")).toMatch(/Ended the review/);
    isSettled = true;
    await resumed;
    reply = LGTM;
    await aWhile();
    expect(toAuthor).toEqual([]);
    expect(next.adopted).toEqual([]);
  });
});

describe("a round that had ended", () => {
  async function endedUntold(): Promise<void> {
    authorAway = true;
    reply = LGTM;
    const first = server();
    await first.ask("requestReview");
    await vi.waitFor(() => expect(first.loops.get("owner/repo#7")).toMatchObject({ running: false, rounds: [{ head: HEAD }] }));
    await first.stop();
  }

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

it("starts with none when what was saved cannot be read, and leaves out what is no review", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const unreadable = keepReviewLoops({ read: () => Promise.reject(new Error("disk")), write: async () => undefined });
  expect(await unreadable.restore()).toEqual([]);
  const good = { ...TARGET, author: AUTHOR, reviewer: REVIEWER, workspace: null, rounds: [], running: true, launches: 1 };
  const bad = [
    null,
    "x",
    {},
    { ...good, author: "../x" },
    { ...good, rounds: [{ head: HEAD, verdict: "yes" }] },
    { ...good, awaited: { head: HEAD } },
    { ...good, agent: "vim" },
    { ...good, launches: -1 },
  ];
  const some = keepReviewLoops({ read: async () => [...bad, good], write: async () => undefined });
  // Nothing awaited it: the call that was starting its round went with the server.
  expect(await some.restore()).toEqual([{ ...good, running: false }]);
  expect([...some.loops.keys()]).toEqual(["owner/repo#7"]);
});

it("saves no review whose reviewer is still to be started, and goes on after a write that failed", async () => {
  const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const write = vi.fn<(records: readonly ReviewLoop[]) => Promise<void>>().mockRejectedValueOnce(new Error("full")).mockResolvedValue(undefined);
  const kept = keepReviewLoops({ read: async () => null, write });
  const loop: ReviewLoop = { ...TARGET, author: AUTHOR, reviewer: "", workspace: null, rounds: [], running: true, launches: 0 };
  kept.loops.set("a", loop);
  kept.save();
  kept.loops.set("b", { ...loop, reviewer: REVIEWER });
  kept.save();
  // Changed after that: this is for the next save.
  kept.loops.set("b", Object.assign(kept.loops.get("b") ?? loop, { launches: 9 }));
  await kept.idle();
  expect(warned).toHaveBeenCalledTimes(1);
  expect(write.mock.calls.map(([records]) => records.map(({ launches }) => launches))).toEqual([[], [0]]);
});
