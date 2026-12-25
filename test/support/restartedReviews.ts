// Two servers, one after the other, on one saved file of reviews (#4308).
import type { Express } from "express";
import { expect, vi } from "vitest";
import type { TurnSnapshot } from "../../common/turnCorrelation.js";
import { SESSION_HEADER } from "../../server/backends/files/presentPathRoot.js";
import { GivenUpError, InputBlockedError } from "../../server/backends/remoteHost/terminalInput.js";
import { mountReviewLoopRoutes, type ReviewLoopRouteDeps, type ReviewWorkspaces } from "../../server/routes/review-loop-routes.js";
import { keepReviewLoops, type KeptLoops } from "../../server/routes/review-loops-kept.js";
import type { ReviewLoop } from "../../server/routes/reviewLoop.js";
import { createSpawnedSessions, type SpawnedSessions } from "../../server/session/spawned-sessions.js";

export const AUTHOR = "0b7d2c1e-1111-4222-8333-944455556666";
export const REVIEWER = "1c8e3d2f-2222-4333-8444-a55566667777";
export const HEAD = "a".repeat(40);
export const NEXT = "b".repeat(40);
const TARGET = { repo: "owner/repo", pr: 7 };
export const LGTM = `REVIEW VERDICT: LGTM (head ${HEAD})`;
const RETRY_MS = 2;
type Handler = (req: { body: unknown; get: (name: string) => string | undefined }, res: { json: (body: { message: string }) => void }) => unknown;

interface World {
  saved: string | null;
  running: Set<string>;
  seed: string;
  reply: string | null;
  head: string;
  toAuthor: string[];
  authorAway: boolean;
  isSettled: boolean;
  dropped: ReviewLoop[];
  closed: string[];
  /** What is no longer to be given a cell by itself. */
  retired: string[];
  /** Runs while the reviewer is being typed to. */
  asTyped: () => void;
  /** GitHub takes its time. */
  isPrSlow: boolean;
  /** Sessions somebody opened again after the first server stopped. */
  reopened: Set<string>;
  /** A dialog is open in the author's terminal all the time. */
  authorHeld: boolean;
  /** One is open in the reviewer's. */
  reviewerHeld: boolean;
  unreadable: boolean;
  /** The reviewer takes its time to be ready for its first request. */
  isSeedLate: boolean;
  typeSeed: () => void;
  /** The wait for an answer ends at once. */
  isLate: boolean;
  /** The replies of before take their time to be read. */
  isReadSlow: boolean;
  /** Every state of the file. */
  writes: string[];
  readFrom: (string | undefined)[];
  servers: Server[];
  clockMs: number;
  /** Runs once a reviewer's worktree was prepared for the next head. */
  asMoved: () => void;
  /** Ended with no terminal here, which only a look at tmux shows. */
  endedUnseen: Set<string>;
  isTmuxSilent: boolean;
  /** The reviewer runs with no terminal here. */
  isUnopened: boolean;
  /** Their agent has ended, and the user's shell goes on. */
  shells: Set<string>;
  /** When a session was made. */
  madeAt: Map<string, number>;
  /** The user has something open beside them, and they were started here. */
  beside: Set<string>;
  /** Runs while the pull request is read. */
  asPrRead: () => void | Promise<void>;
  /** Runs while a reviewer is being started. */
  asStarting: () => void;
  /** Runs while the author's line waits for its turn. */
  asOffered: () => void;
  /** Runs once nothing was found to hold that line back. */
  asCleared: () => void;
  /** Runs as a reviewer is about to be closed. */
  asClosing: () => void;
  /** The sessions reviewers are started in, one after the other; the last again and again. */
  reviewers: string[];
}

const fresh = (): World => ({
  saved: null,
  running: new Set([AUTHOR]),
  seed: "",
  reply: null,
  head: HEAD,
  toAuthor: [],
  authorAway: false,
  isSettled: true,
  dropped: [],
  closed: [],
  retired: [],
  asTyped: () => undefined,
  asMoved: () => undefined,
  asOffered: () => undefined,
  asCleared: () => undefined,
  asClosing: () => undefined,
  asPrRead: () => undefined,
  asStarting: () => undefined,
  endedUnseen: new Set(),
  isTmuxSilent: false,
  isUnopened: false,
  shells: new Set(),
  beside: new Set(),
  madeAt: new Map(),
  isPrSlow: false,
  reopened: new Set(),
  authorHeld: false,
  reviewerHeld: false,
  unreadable: false,
  isSeedLate: false,
  typeSeed: () => undefined,
  isLate: false,
  isReadSlow: false,
  writes: [],
  readFrom: [],
  servers: [],
  clockMs: 0,
  reviewers: [REVIEWER],
});

/** What both servers are in, and what they did to it. */
export const world: World = fresh();
export const newWorld = (): World => Object.assign(world, fresh());
export const stopServers = (): Promise<unknown> => Promise.all(world.servers.map(({ stop }) => stop()));

export interface Server {
  ask: (tool: string, more?: object) => Promise<string>;
  resume: () => Promise<void>;
  isSettling: () => boolean;
  openedAnew: (session: string) => void;
  stop: () => Promise<void>;
  loops: Map<string, ReviewLoop>;
  spawned: SpawnedSessions;
  adopted: string[];
}

const turn = async (): Promise<TurnSnapshot> => (world.reply === null ? { prompt: null, reply: null } : { prompt: world.seed, reply: world.reply });

type WhileUp = <T>(value: T) => Promise<T>;

const terminals = (
  whileUp: WhileUp,
): Pick<ReviewLoopRouteDeps, "send" | "openQuestion" | "permissionPending" | "holdMark" | "textLeft" | "turnReader" | "savedTurnReader"> => ({
  send: async (session, text, options) => {
    await whileUp(null);
    if (session === AUTHOR) world.asOffered();
    if (await options.blocked?.()) throw new InputBlockedError();
    if (session === AUTHOR) world.asCleared();
    if (options.isGivenUp?.()) throw new GivenUpError(session);
    if (session === AUTHOR) world.toAuthor.push(text);
    else {
      world.asTyped();
      world.seed = text;
    }
  },
  openQuestion: async () => whileUp(null),
  permissionPending: (session) => (session === AUTHOR ? world.authorHeld : world.reviewerHeld),
  holdMark: () => "",
  textLeft: () => false,
  turnReader: () => (world.unreadable ? "Cannot be read." : turn),
  savedTurnReader: (session, _agent, dir) => {
    world.readFrom.push(dir);
    return async () => {
      if (await whileUp(world.isReadSlow)) return new Promise(() => undefined);
      return session === REVIEWER ? turn() : { prompt: null, reply: null };
    };
  },
});

const host = (whileUp: WhileUp) =>
  ({
    runsOn: (session, since = Infinity) => world.running.has(session) && !world.reopened.has(session) && (world.madeAt.get(session) ?? 0) <= since,
    isOpenedAnew: (session) => world.reopened.has(session),
    retireReviewer: (session) => world.retired.push(session),
    dirOf: (session) => `/dir/of/${session}`,
    sleep: async (ms) => {
      await new Promise((resolve) => setTimeout(resolve, Math.min(ms, RETRY_MS)));
      await whileUp(null);
    },
    now: () => {
      if (world.isLate) world.clockMs += 3_600_000;
      return world.clockMs;
    },
    nonce: () => "nonce000",
    isSettled: async () => world.isSettled,
    settingsOf: async () => ({ reviewer: "codex", maxRounds: 3, requiredLgtm: 1, skill: "s" }),
    prState: async () => {
      await world.asPrRead();
      return world.isPrSlow ? new Promise(() => undefined) : { open: true, head: world.head, ci: "passing" };
    },
    isRunning: (session) => world.running.has(session),
    runsUnopened: (session) => (session === AUTHOR && world.authorAway) || world.endedUnseen.has(session) || (session === REVIEWER && world.isUnopened),
    closeIfOurs: async (session, close) => {
      world.asClosing();
      return world.shells.has(session) ? null : close();
    },
    closeIfAlone: async (session, close) => (world.shells.has(session) || world.beside.has(session) ? null : close()),
    isTold: () => !world.isTmuxSilent,
    lookAgain: async () => {
      if (world.isTmuxSilent) return false;
      world.endedUnseen.forEach((session) => world.running.delete(session));
      world.endedUnseen.clear();
      return true;
    },
    agentOf: (session) => (world.running.has(session) ? "codex" : undefined),
    close: async (session) => {
      world.closed.push(session);
      return true;
    },
  }) satisfies Partial<ReviewLoopRouteDeps>;

const workspacesFor = (spawned: SpawnedSessions, adopted: string[]): ReviewWorkspaces => ({
  adopt: ({ clone }) => adopted.push(clone ?? ""),
  start: async (spec) => {
    world.seed = spec.seed;
    const session = (world.reviewers.length > 1 ? world.reviewers.shift() : world.reviewers[0]) ?? REVIEWER;
    spawned.recordSpawn(session, AUTHOR);
    world.typeSeed = spec.onSeedSent;
    if (!world.isSeedLate) world.typeSeed();
    world.running.add(session);
    world.asStarting();
    return { session, workspace: "/review/7", clone: "/src/repo" };
  },
  move: async (_loop, _head, isWanted) => {
    world.asMoved();
    return isWanted() ? null : "wanted no more";
  },
  drop: async (loop) => {
    world.dropped.push(loop);
  },
});

function spawnedOver(kept: KeptLoops): SpawnedSessions {
  const sessions = createSpawnedSessions();
  return {
    ...sessions,
    rememberSent: (session, text) => {
      sessions.rememberSent(session, text);
      kept.noteSent(session, text);
    },
  };
}

export function server(): Server {
  let isUp = true;
  // One that has stopped does nothing more, whatever it was waiting for.
  const whileUp = async <T>(value: T): Promise<T> => (isUp ? value : new Promise<T>(() => undefined));
  const kept = keepReviewLoops({
    setAside: async () => "aside",
    read: async () => (world.saved === null ? null : (JSON.parse(world.saved) as unknown)),
    write: async (records) => {
      if (!isUp) return;
      world.saved = JSON.stringify(records);
      world.writes.push(world.saved);
    },
  });
  const spawned = spawnedOver(kept);
  const adopted: string[] = [];
  const routes: Record<string, Handler> = {};
  const deps: ReviewLoopRouteDeps = {
    ...terminals(whileUp),
    ...host(whileUp),
    spawned,
    loops: kept.loops,
    saveLoops: kept.save,
    restoreLoops: kept.restore,
    adoptReviewer: ({ reviewer }) => adopted.push(reviewer),
    workspaces: workspacesFor(spawned, adopted),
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
  world.servers.push(started);
  return started;
}

export const told = (count: number): Promise<void> => vi.waitFor(() => expect(world.toAuthor).toHaveLength(count));
export const aWhile = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 40));

/** The first server has started round 1, and stopped with it. */
export async function stoppedInRound1(): Promise<void> {
  const first = server();
  expect(await first.ask("requestReview")).toMatch(/Round 1 of/);
  await first.stop();
}
