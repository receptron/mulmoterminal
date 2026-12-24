// @vitest-environment node
// What a review round types says what to do next, so it is typed only while that is still what to do.
import type { Express } from "express";
import { beforeEach, expect, it, vi } from "vitest";
import { mountReviewLoopRoutes, type ReviewLoopRouteDeps } from "../../../server/routes/review-loop-routes.js";
import type { ReviewLoop } from "../../../server/routes/reviewLoop.js";
import { createSpawnedSessions } from "../../../server/session/spawned-sessions.js";
import { GivenUpError, InputBlockedError, NotTypedError, type SendOptions } from "../../../server/backends/remoteHost/terminalInput.js";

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
  const spawned = createSpawnedSessions();
  spawned.recordSpawn(REVIEWER, AUTHOR);
  const deps: ReviewLoopRouteDeps = {
    spawned,
    send,
    openQuestion: async () => null,
    permissionPending: () => false,
    holdMark: () => "",
    turnReader: () => async () => (reply === null ? { prompt: null, reply: null } : { prompt: asked, reply }),
    sleep: () => new Promise((resolve) => setTimeout(resolve, RETRY_MS)),
    now: () => 0,
    nonce: () => "nonce000",
    loops,
    settingsOf: async () => ({ reviewer: "codex", ci: "ignore", maxRounds: 3, requiredLgtm: 1, skill: "s", merge: "ask" }),
    prState: async () => ({ open: true, head, ci: "passing" }),
    agentOf: () => "codex",
    close: () => true,
    workspaces: { start: vi.fn(), move: async () => null, drop: async () => {} },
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
