// @vitest-environment node
// What a review round types says what to do next, so it is typed only while that is still what to do.
import type { Express } from "express";
import { beforeEach, expect, it, vi } from "vitest";
import { noLoopsKept } from "../../support/noLoopsKept.js";
import { mountReviewLoopRoutes, type ReviewLoopRouteDeps } from "../../../server/routes/review-loop-routes.js";
import { DELIVERY_RETRY_MS } from "../../../server/routes/deliverWhenFree.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { createSpawnedSessions } from "../../../server/session/spawned-sessions.js";
import { GivenUpError, InputBlockedError, NotTypedError, SubmitLostError, type SendOptions } from "../../../server/backends/remoteHost/terminalInput.js";

const AUTHOR = "1c8e3d2f-1111-4333-8444-a55566667777";
const REVIEWER = "1c8e3d2f-2222-4333-8444-a55566667777";
const TARGET = { repo: "owner/repo", pr: 7 };
const RETRY_MS = 2;

type Answer = { json: (body: { message: string }) => void };
type Handler = (req: { body: unknown; get: () => string }, res: Answer) => Promise<void>;

let head: string;
let reply: string | null;
let asked: string;
let authorAway: boolean;
let toReviewer: (options: SendOptions) => Promise<void>;
let toAuthor: string[];
let reviewerHeld: boolean;
let lookAtPr: () => Promise<void>;
let startReviewer: ReviewLoopRouteDeps["workspaces"]["start"];
let close: ReviewLoopRouteDeps["close"];
let reviewerGone: boolean;
/** The author runs in tmux with no terminal here, as after a restart of the server. */
let authorUnopened: boolean;
let unreadable: boolean;
let rememberSent: ReturnType<typeof vi.spyOn>;
/** While set, the look at the reviewer's reply does not come round again. */
let nextLook: Promise<void> | null;
let loops: Map<string, ReviewLoop>;
let routes: Record<string, Handler>;

async function send(session: string, text: string, options: SendOptions): Promise<void> {
  if (session === REVIEWER) {
    await toReviewer(options);
    asked = text;
    return;
  }
  if (authorAway) throw new NotTypedError(session);
  if (options.isGivenUp?.()) throw new GivenUpError(session);
  toAuthor.push(text);
}

const call = async (path: string): Promise<string> => {
  let message = "";
  await routes[path]?.({ body: { ...TARGET, reviewer: REVIEWER }, get: () => AUTHOR }, { json: (body) => (message = body.message) });
  return message;
};
const request = (): Promise<string> => call("/api/plugin/requestReview");
const aWhile = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10 * RETRY_MS));
const lgtm = (): string => `REVIEW VERDICT: LGTM (head ${head})`;

beforeEach(async () => {
  [head, asked, authorAway, toAuthor, loops, routes] = ["a".repeat(40), "", true, [], new Map(), {}];
  toReviewer = async () => {};
  reply = lgtm();
  reviewerHeld = false;
  [reviewerGone, unreadable, nextLook, authorUnopened] = [false, false, null, false];
  lookAtPr = async () => {};
  startReviewer = vi.fn();
  close = async () => true;
  const spawned = createSpawnedSessions();
  spawned.recordSpawn(REVIEWER, AUTHOR);
  rememberSent = vi.spyOn(spawned, "rememberSent");
  const deps: ReviewLoopRouteDeps = {
    spawned,
    send,
    openQuestion: async () => null,
    permissionPending: (session) => session === REVIEWER && reviewerHeld,
    turnReader: () => (unreadable ? "no reader" : async () => (reply === null ? { prompt: null, reply: null } : { prompt: asked, reply })),
    sleep: (ms) => (ms !== DELIVERY_RETRY_MS && nextLook) || new Promise((resolve) => setTimeout(resolve, RETRY_MS)),
    now: () => 0,
    nonce: () => "nonce000",
    loops,
    ...noLoopsKept,
    settingsOf: async () => ({ reviewer: "codex", ci: "ignore", maxRounds: 3, requiredLgtm: 1, skill: "s", merge: "ask" }),
    prState: async () => {
      await lookAtPr();
      return { open: true, head, ci: "passing" };
    },
    isRunning: () => true,
    runsUnopened: (session) => session === AUTHOR && authorUnopened,
    agentOf: (session) => {
      const hasNoTerminal = session === REVIEWER ? reviewerGone : authorUnopened;
      return hasNoTerminal ? undefined : "codex";
    },
    close: (session) => close(session),
    workspaces: { adopt: () => undefined, start: (...of) => startReviewer(...of), move: async () => null, drop: async () => {} },
  };
  const app = { post: (path: string, handler: Handler) => (routes[path] = handler) } as unknown as Express;
  mountReviewLoopRoutes(app, deps);
  expect(await request()).toMatch(/Round 1 of/);
});

const firstRoundOver = (): Promise<void> => vi.waitFor(() => expect(loops.get("owner/repo#7")).toMatchObject({ running: false, rounds: [{ head }] }));

it("drops a result the next round has overtaken, and types that round's", async () => {
  await firstRoundOver();
  head = "b".repeat(40);
  reply = null;
  expect(await request()).toMatch(/Round 2 of/);
  authorAway = false;
  await aWhile();
  expect(toAuthor).toEqual([]);
  reply = lgtm();
  await vi.waitFor(() => expect(toAuthor).toEqual([expect.stringMatching(/round 2\/3/)]));
});

it("holds a result while the next round is being asked for, and types it when that did not reach the reviewer", async () => {
  await firstRoundOver();
  head = "b".repeat(40);
  let refuse = (): void => {};
  toReviewer = () => new Promise((_resolve, reject) => (refuse = () => reject(new InputBlockedError())));
  const next = request();
  await aWhile();
  authorAway = false;
  await aWhile();
  expect(toAuthor).toEqual([]);
  refuse();
  expect(await next).toMatch(/nothing was sent/);
  await vi.waitFor(() => expect(toAuthor).toEqual([expect.stringMatching(/round 1\/3/)]));
});

it("keeps the review of an author that runs with no terminal here, and types its result once somebody opens it", async () => {
  await firstRoundOver();
  const loop = loops.get("owner/repo#7");
  [authorUnopened, authorAway] = [true, false];
  head = "b".repeat(40);
  expect(await request()).toMatch(/Round 2 of/);
  await vi.waitFor(() => expect(loop?.rounds).toHaveLength(2));
  expect(loops.get("owner/repo#7")).toBe(loop);
  await aWhile();
  expect(toAuthor).toEqual([]);
  authorUnopened = false;
  await vi.waitFor(() => expect(toAuthor).toEqual([expect.stringMatching(/round 2\/3/)]));
});

it("types no request once the review is ended while the reviewer's screen is looked at", async () => {
  await firstRoundOver();
  head = "b".repeat(40);
  toReviewer = async ({ isGivenUp }) => {
    await call("/api/plugin/endReview");
    if (isGivenUp?.()) throw new GivenUpError(REVIEWER);
  };
  expect(await request()).toMatch(/ended before its request was typed; nothing was sent/);
  expect(loops.size).toBe(0);
});

it.each<[string, () => Promise<void>]>([
  ["went out", async () => undefined],
  ["may have gone out", async () => Promise.reject(new SubmitLostError(REVIEWER))],
  ["is left in the reviewer's input box", async () => Promise.reject(new InputBlockedError("", true))],
])("promises no result of a review that was ended after its request was pasted, when that %s", async (_what, settle) => {
  await firstRoundOver();
  const loop = loops.get("owner/repo#7");
  rememberSent.mockClear();
  head = "b".repeat(40);
  toReviewer = async ({ isGivenUp }) => {
    expect(isGivenUp?.()).toBe(false);
    await call("/api/plugin/endReview");
    return settle();
  };
  expect(await request()).toMatch(/ended while its request was being typed, so no result will come/);
  expect(rememberSent).not.toHaveBeenCalled();
  expect(loop?.launches).toBe(1);
});

it("does not say that the reviewer waits for the user once it has answered, while the PR is looked at", async () => {
  await firstRoundOver();
  head = "b".repeat(40);
  reply = null;
  expect(await request()).toMatch(/Round 2 of/);
  reviewerHeld = true;
  await aWhile();
  let looked = (): void => {};
  lookAtPr = () => new Promise((resolve) => (looked = () => resolve()));
  reply = lgtm();
  await aWhile();
  authorAway = false;
  await aWhile();
  expect(toAuthor).toEqual([]);
  looked();
  await vi.waitFor(() => expect(toAuthor).toEqual([expect.stringMatching(/round 2\/3/)]));
});

it("leaves the review that took the place of one whose reviewer could not be started", async () => {
  await firstRoundOver();
  await call("/api/plugin/endReview");
  const taken: ReviewLoop[] = [];
  startReviewer = async () => {
    const own = loops.get("owner/repo#7");
    if (own) taken.push({ ...own });
    taken.forEach((loop) => loops.set("owner/repo#7", loop));
    throw new Error("no worktree");
  };
  let message = "";
  await routes["/api/plugin/requestReview"]?.({ body: TARGET, get: () => AUTHOR }, { json: (body) => (message = body.message) });
  expect(message).toMatch(/no worktree/);
  expect(taken).toHaveLength(1);
  expect(loops.get("owner/repo#7")).toBe(taken[0]);
});

it.each([
  ["cannot be started", false],
  ["has replies that cannot be read", true],
])("still types that the reviewer stopped in its first round, when the one asked for in its place %s", async (_what, starts) => {
  await call("/api/plugin/endReview");
  reply = null;
  expect(await request()).toMatch(/Round 1 of/);
  reviewerGone = true;
  await vi.waitFor(() => expect(loops.get("owner/repo#7")).toMatchObject({ running: false, rounds: [] }));
  unreadable = starts;
  startReviewer = async () => (starts ? { session: "1c8e3d2f-3333-4333-8444-a55566667777", workspace: "/w", clone: "/c" } : "no worktree");
  let message = "";
  await routes["/api/plugin/requestReview"]?.({ body: TARGET, get: () => AUTHOR }, { json: (body) => (message = body.message) });
  expect(message).toMatch(/no worktree|no reader/);
  authorAway = false;
  await vi.waitFor(() => expect(toAuthor).toEqual([expect.stringMatching(/is no longer running/)]));
});

it("does not say that the reviewer waits for the user once it has stopped, before the next look at its reply", async () => {
  await firstRoundOver();
  head = "b".repeat(40);
  reply = null;
  reviewerHeld = true;
  expect(await request()).toMatch(/Round 2 of/);
  let look = (): void => {};
  nextLook = new Promise((resolve) => (look = resolve));
  await aWhile();
  reviewerGone = true;
  authorAway = false;
  await aWhile();
  expect(toAuthor).toEqual([]);
  nextLook = null;
  look();
  await vi.waitFor(() => expect(toAuthor).toEqual([expect.stringMatching(/is no longer running/)]));
});

it("ends a reviewer that no review waits for any more before the next one is started", async () => {
  await firstRoundOver();
  await call("/api/plugin/endReview");
  const order: string[] = [];
  let started = (): void => {};
  startReviewer = async () => {
    order.push("start");
    if (order.length > 1) return "no more";
    await new Promise<void>((resolve) => (started = resolve));
    return { session: "1c8e3d2f-3333-4333-8444-a55566667777", workspace: "/w", clone: "/c" };
  };
  close = async () => {
    await aWhile();
    order.push("closed");
    return true;
  };
  const ask = async () => routes["/api/plugin/requestReview"]?.({ body: TARGET, get: () => AUTHOR }, { json: () => undefined });
  const first = ask();
  await vi.waitFor(() => expect(order).toEqual(["start"]));
  await call("/api/plugin/endReview");
  const next = ask();
  await aWhile();
  started();
  await Promise.all([first, next]);
  expect(order).toEqual(["start", "closed", "start"]);
});

it("starts no reviewer for a review that ended while it waited for the one before to be closed", async () => {
  await firstRoundOver();
  let closed = (): void => {};
  close = () => new Promise((resolve) => (closed = () => resolve(true)));
  const ending = call("/api/plugin/endReview");
  const start = vi.fn<ReviewLoopRouteDeps["workspaces"]["start"]>(async () => "no worktree");
  startReviewer = start;
  let message = "";
  const next = routes["/api/plugin/requestReview"]?.({ body: TARGET, get: () => AUTHOR }, { json: (body) => (message = body.message) });
  await vi.waitFor(() => expect(loops.size).toBe(1));
  const endingToo = call("/api/plugin/endReview");
  closed();
  await Promise.all([ending, endingToo, next]);
  expect(message).toContain("ended before its reviewer was started");
  expect(start).not.toHaveBeenCalled();
});

it("starts the reviewer of another pull request while one waits for the reviewer before it to be closed", async () => {
  await firstRoundOver();
  let closed = (): void => {};
  close = () => new Promise((resolve) => (closed = () => resolve(true)));
  const ending = call("/api/plugin/endReview");
  const next = routes["/api/plugin/requestReview"]?.({ body: TARGET, get: () => AUTHOR }, { json: () => undefined });
  await vi.waitFor(() => expect(loops.size).toBe(1));
  const start = vi.fn<ReviewLoopRouteDeps["workspaces"]["start"]>(async () => "no worktree");
  startReviewer = start;
  let message = "";
  await routes["/api/plugin/requestReview"]?.({ body: { ...TARGET, pr: TARGET.pr + 1 }, get: () => AUTHOR }, { json: (body) => (message = body.message) });
  expect(message).toContain("no worktree");
  expect(start).toHaveBeenCalledTimes(1);
  closed();
  await Promise.all([ending, next]);
});
