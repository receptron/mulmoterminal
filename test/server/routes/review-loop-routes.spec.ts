// @vitest-environment node
// requestReview / endReview (#3409): the server sends a round to the reviewer, waits for it in the
// background, and types how it ended into the author's session. What matters most is what must not
// happen — a round to a session the caller did not start or one that runs another agent, two rounds
// at once, a result delivered after the loop ended, a result typed over an open dialog.
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Express } from "express";
import type { AskQuestionEvent } from "../../../common/askQuestion.js";
import type { TurnSnapshot } from "../../../common/turnCorrelation.js";
import type { ReviewSettings } from "../../../common/reviewSettings.js";
import { noLoopsKept } from "../../support/noLoopsKept.js";
import { mountReviewLoopRoutes, type ReviewWorkspaces } from "../../../server/routes/review-loop-routes.js";
import { DELIVERY_ATTEMPTS } from "../../../server/routes/deliverWhenFree.js";
import { REVIEW_WAIT_MS, type ReviewLoop } from "../../../server/routes/reviewLoop.js";
import type { PrReviewState } from "../../../server/git/pr-review-state.js";
import { createSpawnedSessions, type SpawnedSessions } from "../../../server/session/spawned-sessions.js";
import { InputBlockedError, NotTypedError, SubmitLostError, type SendOptions } from "../../../server/backends/remoteHost/terminalInput.js";
import { SESSION_HEADER } from "../../../server/backends/files/presentPathRoot.js";

const AUTHOR = "0b7d2c1e-1111-4222-8333-944455556666";
const REVIEWER = "1c8e3d2f-2222-4333-8444-a55566667777";
const OTHER = "2d9f4e30-3333-4444-8555-b66677778888";
const REVIEWER2 = "3ea05f41-4444-4555-8666-c77788889999";
const REVIEWERS = new Set([REVIEWER, REVIEWER2]);
const HEAD = "a".repeat(40);
const NEXT = "b".repeat(40);
const SETTINGS: ReviewSettings = { reviewer: "codex", maxRounds: 3, requiredLgtm: 1, skill: "team-review" };
const BODY = { repo: "owner/repo", pr: 7, reviewer: REVIEWER };

interface Req {
  body: unknown;
  get(name: string): string | undefined;
}
type Handler = (req: Req, res: { json: (body: { message?: string }) => void }) => unknown;

const send = vi.fn<(sessionId: string, text: string, options: SendOptions) => Promise<unknown>>(async () => undefined);
const openQuestion = vi.fn<(sessionId: string) => Promise<AskQuestionEvent | null>>(async () => null);
const close = vi.fn<(session: string) => boolean>(() => true);
const WORKSPACE = "/review/owner-repo-pr7";
/** The reviewer MulmoTerminal starts when a request names none. */
const startReviewer = vi.fn<ReviewWorkspaces["start"]>();
const moveReviewer = vi.fn<(loop: ReviewLoop, head: string) => Promise<string | null>>();
const dropWorkspace = vi.fn<(loop: ReviewLoop) => Promise<void>>();
/** Sessions whose agent reported a permission prompt it is still waiting on. */
let permissionPending: Set<string>;
/** Sessions whose replies the turn reader refuses. */
let unreadable: Set<string>;
let reply: string | null;
let settings: ReviewSettings | string;
let pr: PrReviewState | string;
/** When set, every PR read waits on it — to hold a round between its answer and its message. */
let prGate: (() => Promise<void>) | null;
let sleep: (ms: number) => Promise<void>;
let agent: string | undefined;
let unopened = new Set<string>();
/** Sessions other than the reviewer that are running here. */
let running: Set<string>;
let spawned: SpawnedSessions;
let loops = new Map<string, ReviewLoop>();
let clock_ms = 0;
const TICK_MS = 1000;

/** What the reviewer last received, so its turn can answer exactly that prompt. */
const sentToReviewer = (): string =>
  send.mock.calls.filter(([session]) => REVIEWERS.has(session)).at(-1)?.[1] ?? startReviewer.mock.calls.at(-1)?.[0].seed ?? "";
const typedToAuthor = (): string[] => send.mock.calls.filter(([session]) => session === AUTHOR).map(([, text]) => text);

function agentOf(session: string): string | undefined {
  if (REVIEWERS.has(session)) return agent;
  return running.has(session) ? "claude" : undefined;
}

async function readTurn(): Promise<TurnSnapshot> {
  return reply === null ? { prompt: null, reply: null } : { prompt: sentToReviewer(), reply };
}

function routes(): { requestRoute: Handler; endRoute: Handler } {
  const map: Record<string, Handler> = {};
  const app = { post: (path: string, handler: Handler) => (map[path] = handler) } as unknown as Express;
  mountReviewLoopRoutes(app, {
    spawned,
    send,
    openQuestion,
    permissionPending: (session) => permissionPending.has(session),
    turnReader: (session) => (unreadable.has(session) ? `Replies from session ${session} cannot be read yet.` : readTurn),
    sleep: (ms) => sleep(ms),
    now: () => (clock_ms += TICK_MS),
    nonce: () => "nonce000",
    loops,
    ...noLoopsKept,
    settingsOf: async () => settings,
    prState: async () => {
      await prGate?.();
      return pr;
    },
    isRunning: (session) => running.has(session),
    runsUnopened: (session) => unopened.has(session),
    agentOf,
    close: async (session) => close(session),
    workspaces: { adopt: () => undefined, start: startReviewer, move: moveReviewer, drop: dropWorkspace },
  });
  const requestRoute = map["/api/plugin/requestReview"];
  const endRoute = map["/api/plugin/endReview"];
  if (!requestRoute || !endRoute) throw new Error("routes not mounted");
  return { requestRoute, endRoute };
}

const req = (body: unknown, caller: string | null = AUTHOR): Req => ({
  body,
  get: (name) => (name.toLowerCase() === SESSION_HEADER ? (caller ?? undefined) : undefined),
});

async function call(handler: Handler, request: Req): Promise<string> {
  let message = "";
  await handler(request, { json: (body) => (message = body.message ?? "") });
  return message;
}

const roundsEnded = (count: number): Promise<void> => vi.waitFor(() => expect(typedToAuthor()).toHaveLength(count));

beforeEach(() => {
  // Ends any round a previous test left waiting: its watcher stops once its loop is gone.
  loops.clear();
  unopened = new Set();
  send.mockReset();
  send.mockImplementation(async () => undefined);
  openQuestion.mockReset();
  openQuestion.mockImplementation(async () => null);
  permissionPending = new Set();
  unreadable = new Set();
  close.mockReset();
  close.mockImplementation(() => true);
  startReviewer.mockReset();
  startReviewer.mockImplementation(async () => {
    spawned.recordSpawn(REVIEWER2, AUTHOR);
    return { session: REVIEWER2, workspace: WORKSPACE, clone: "/src/repo" };
  });
  moveReviewer.mockReset();
  moveReviewer.mockImplementation(async () => null);
  dropWorkspace.mockReset();
  dropWorkspace.mockImplementation(async () => undefined);
  reply = "REVIEW VERDICT: LGTM (head aaaaaaa)\n- nothing";
  settings = SETTINGS;
  pr = { open: true, head: HEAD, ci: "passing" };
  agent = "codex";
  prGate = null;
  sleep = async () => undefined;
  running = new Set([AUTHOR, OTHER]);
  spawned = createSpawnedSessions();
  spawned.recordSpawn(REVIEWER, AUTHOR);
  loops = new Map();
  clock_ms = 0;
});

describe("requestReview refuses before anything is sent", () => {
  it.each<[string, () => void, Req, RegExp]>([
    ["a call from outside a terminal", () => undefined, req(BODY, null), /only from a MulmoTerminal terminal/],
    ["a reviewer the caller did not start", () => spawned.recordSpawn(REVIEWER, OTHER), req(BODY), /started by another session/],
    ["a repository that declares no review", () => (settings = "owner/repo declares no review settings"), req(BODY), /declares no review settings/],
    ["a reviewer running another agent", () => (agent = "claude"), req(BODY), /declares codex as its reviewer, but session .* runs claude/],
    ["a reviewer not running here", () => (agent = undefined), req(BODY), /is not running here/],
    ["a PR gh cannot read", () => (pr = "no such PR"), req(BODY), /Could not read owner\/repo#7: no such PR/],
    ["a closed PR", () => (pr = { open: false, head: HEAD, ci: "passing" }), req(BODY), /is not open/],
    ["a malformed request", () => undefined, req({ repo: "owner/repo" }), /requestReview: /],
  ])("%s", async (_label, arrange, request, reason) => {
    arrange();
    expect(await call(routes().requestRoute, request)).toMatch(reason);
    expect(send).not.toHaveBeenCalled();
    expect(loops.size).toBe(0);
  });
});

describe("a review round", () => {
  it("sends the reviewer a tagged request, and types the merge condition into the author once it answers", async () => {
    const answer = await call(routes().requestRoute, req(BODY));
    expect(answer).toMatch(/Round 1 of owner\/repo#7 was sent/);
    expect(sentToReviewer()).toMatch(/^Review pull request #7 of owner\/repo at head a{40} .* \[sendToSession nonce000\]$/);
    expect(spawned.lastSentTo(REVIEWER)).toBe(sentToReviewer());
    expect(sentToReviewer()).toContain(`Follow the ${SETTINGS.skill} skill`);
    await roundsEnded(1);
    expect(typedToAuthor()[0]).toMatch(/round 1\/3, reviewer codex .*LGTM on head aaaaaaa\. Merge condition met/);
    expect(loops.get("owner/repo#7")).toMatchObject({ rounds: [{ head: HEAD, verdict: "lgtm" }], running: false });
  });

  it("refuses a second round while the first runs", async () => {
    reply = null;
    const { requestRoute } = routes();
    await call(requestRoute, req(BODY));
    expect(await call(requestRoute, req(BODY))).toMatch(/still running/);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("starts only one round when two requests race", async () => {
    reply = null;
    const { requestRoute } = routes();
    const answers = await Promise.all([call(requestRoute, req(BODY)), call(requestRoute, req(BODY))]);
    expect(answers.filter((answer) => /was sent/.test(answer))).toHaveLength(1);
    expect(answers.filter((answer) => /still running/.test(answer))).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("will not review a turned-down head again, and reviews the next one", async () => {
    reply = "REVIEW VERDICT: CHANGES REQUESTED (head aaaaaaa)\n- P2: x";
    const { requestRoute } = routes();
    await call(requestRoute, req(BODY));
    await roundsEnded(1);
    expect(typedToAuthor()[0]).toMatch(/CHANGES REQUESTED.*Fix them, push/);
    expect(await call(requestRoute, req(BODY))).toMatch(/push before asking again/);
    pr = { open: true, head: NEXT, ci: "pending" };
    reply = "REVIEW VERDICT: LGTM (head bbbbbbb)";
    expect(await call(requestRoute, req(BODY))).toMatch(/Round 2 of/);
    expect(sentToReviewer()).toMatch(/repeats one you raised before/);
    await roundsEnded(2);
    expect(typedToAuthor()[1]).toMatch(/round 2\/3.*1\/1 LGTM on the current head, but CI is pending/);
  });

  it("records a round whose reply opens with no verdict line as one without a verdict", async () => {
    reply = "I looked at it and it seems fine.";
    await call(routes().requestRoute, req(BODY));
    await roundsEnded(1);
    expect(typedToAuthor()[0]).toMatch(/no verdict on head/);
    expect(loops.get("owner/repo#7")?.rounds).toEqual([{ head: HEAD, verdict: null }]);
  });

  it("tells the author when the reviewer never answers", async () => {
    reply = null;
    await call(routes().requestRoute, req(BODY));
    await roundsEnded(1);
    expect(clock_ms).toBeGreaterThanOrEqual(REVIEW_WAIT_MS);
    expect(typedToAuthor()[0]).toMatch(/no answer on head.*has not answered/);
  });

  it("starts nothing when a dialog holds the reviewer, and lets the next call try again", async () => {
    send.mockImplementationOnce(async () => {
      throw new InputBlockedError();
    });
    const { requestRoute } = routes();
    expect(await call(requestRoute, req(BODY))).toMatch(/waiting on a question dialog, a permission prompt or a screen of its start.*; nothing was sent/);
    expect(loops.get("owner/repo#7")?.running).toBe(false);
    expect(await call(requestRoute, req(BODY))).toMatch(/Round 1 of/);
  });

  it.each([
    ["may have been submitted", () => new SubmitLostError(REVIEWER), /Round 1 of.*not certain that it was submitted.*input box/],
    ["waits for its Enter behind a dialog", () => new InputBlockedError("", true), /Round 1 of.*not submitted yet.*press Enter/],
  ])("runs a round that %s, once, and counts its reply", async (_what, failure, told) => {
    send.mockImplementationOnce(async () => {
      throw failure();
    });
    const { requestRoute } = routes();
    expect(await call(requestRoute, req(BODY))).toMatch(told);
    expect(await call(requestRoute, req(BODY))).toMatch(/is still running/);
    await roundsEnded(1);
    expect(send.mock.calls.filter(([session]) => session === REVIEWER)).toHaveLength(1);
    expect(loops.get("owner/repo#7")?.rounds).toMatchObject([{ head: HEAD, verdict: expect.anything() }]);
  });

  // An Enter typed into a permission prompt answers it, so neither the request nor the result may be typed there.
  it("types into neither the reviewer nor the author while a permission prompt holds it", async () => {
    let typedIntoAuthor = 0;
    send.mockImplementation(async (session, _text, options) => {
      if (await options.blocked?.()) throw new InputBlockedError();
      if (session === AUTHOR) typedIntoAuthor += 1;
    });
    permissionPending.add(REVIEWER);
    const { requestRoute } = routes();
    expect(await call(requestRoute, req(BODY))).toMatch(/a permission prompt or .*; nothing was sent/);
    permissionPending.clear();
    permissionPending.add(AUTHOR);
    let held = 0;
    sleep = async () => {
      held += 1;
      if (held === 2) permissionPending.clear();
    };
    expect(await call(requestRoute, req(BODY))).toMatch(/Round 1 of/);
    await vi.waitFor(() => expect(typedIntoAuthor).toBe(1));
    expect(held).toBe(2);
    expect(typedToAuthor()).toHaveLength(3);
  });

  it.each([
    ["a dialog is open in the author's session", () => new InputBlockedError()],
    ["another pane is in front of the author's", () => new NotTypedError(AUTHOR)],
  ])("holds the result while %s, then types it", async (_why, refusal) => {
    let blockedTimes = 2;
    send.mockImplementation(async (session) => {
      if (session === AUTHOR && blockedTimes-- > 0) throw refusal();
    });
    await call(routes().requestRoute, req(BODY));
    await vi.waitFor(() => expect(send.mock.calls.filter(([session]) => session === AUTHOR)).toHaveLength(3));
  });

  it.each([
    ["was not confirmed", () => new SubmitLostError(AUTHOR)],
    ["is in the box, its Enter held back", () => new InputBlockedError("", true)],
  ])("types a result that %s no second time", async (_why, failure) => {
    send.mockImplementation(async (session) => {
      if (session === AUTHOR) throw failure();
    });
    await call(routes().requestRoute, req(BODY));
    await roundsEnded(1);
    await new Promise((resolve) => setImmediate(resolve));
    expect(typedToAuthor()).toHaveLength(1);
  });

  it("gives up on delivery after the last attempt rather than retrying forever", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    send.mockImplementation(async (session) => {
      if (session === AUTHOR) throw new InputBlockedError();
    });
    await call(routes().requestRoute, req(BODY));
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
    expect(typedToAuthor()).toHaveLength(DELIVERY_ATTEMPTS);
    error.mockRestore();
  });
});

describe("an author that is gone", () => {
  it("no longer holds the PR: another session may take the review over, and the old round says nothing", async () => {
    reply = null;
    const { requestRoute } = routes();
    await call(requestRoute, req(BODY));
    spawned.recordSpawn(REVIEWER2, OTHER);
    const takeOver = req({ ...BODY, reviewer: REVIEWER2 }, OTHER);
    expect(await call(requestRoute, takeOver)).toMatch(/Another session is running/);
    running.delete(AUTHOR);
    expect(await call(requestRoute, takeOver)).toMatch(/Round 1 of/);
    // The old reviewer answered to the old author alone, so nobody is left to use it.
    expect(close).toHaveBeenCalledWith(REVIEWER);
    expect(close).not.toHaveBeenCalledWith(REVIEWER2);
    expect(loops.get("owner/repo#7")?.author).toBe(OTHER);
    reply = "REVIEW VERDICT: LGTM (head aaaaaaa)";
    await vi.waitFor(() => expect(send.mock.calls.filter(([session]) => session === OTHER)).toHaveLength(1));
    expect(typedToAuthor()).toEqual([]);
  });
});

describe("findings of the first review round", () => {
  it("does not count an LGTM naming another commit", async () => {
    reply = "REVIEW VERDICT: LGTM (head bbbbbbb)";
    await call(routes().requestRoute, req(BODY));
    await roundsEnded(1);
    expect(loops.get("owner/repo#7")?.rounds).toEqual([{ head: HEAD, verdict: null }]);
    expect(typedToAuthor()[0]).not.toMatch(/Merge condition met/);
  });

  it("keeps one reviewer session to one PR", async () => {
    reply = null;
    const { requestRoute } = routes();
    await call(requestRoute, req(BODY));
    expect(await call(requestRoute, req({ ...BODY, pr: 8 }))).toMatch(/already reviewing owner\/repo#7/);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("holds the claim until the round's result is written, so the next round cannot slip in", async () => {
    let release = (): void => undefined;
    const { requestRoute } = routes();
    // Only the round's own read of the PR (the second) waits; both requests' checks read it at once.
    // Counted rather than armed after the first call returns, which would race the round's read.
    let held = false;
    let reads = 0;
    prGate = async () => {
      reads += 1;
      if (reads !== 2) return;
      held = true;
      await new Promise<void>((resolve) => (release = resolve));
    };
    await call(requestRoute, req(BODY));
    await vi.waitFor(() => expect(held).toBe(true));
    pr = { open: true, head: NEXT, ci: "passing" };
    expect(await call(requestRoute, req(BODY))).toMatch(/has just ended/);
    release();
    await roundsEnded(1);
    expect(typedToAuthor()[0]).toMatch(/round 1\/3/);
  });

  it("types nothing once endReview runs while a dialog holds the result back", async () => {
    // Real time between attempts, so endReview lands among them rather than after all of them.
    sleep = () => new Promise((resolve) => setTimeout(resolve, 2));
    send.mockImplementation(async (session) => {
      if (session === AUTHOR) throw new InputBlockedError();
    });
    const { requestRoute, endRoute } = routes();
    await call(requestRoute, req(BODY));
    await vi.waitFor(() => expect(typedToAuthor().length).toBeGreaterThan(0));
    await call(endRoute, req({ repo: "owner/repo", pr: 7 }));
    const attempts = typedToAuthor().length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(typedToAuthor().length).toBeLessThanOrEqual(attempts + 1);
    expect(typedToAuthor().length).toBeLessThan(DELIVERY_ATTEMPTS);
  });

  it("tells the author at once when the reviewer stops running, counting no round", async () => {
    reply = null;
    await call(routes().requestRoute, req(BODY));
    agent = undefined;
    await roundsEnded(1);
    expect(typedToAuthor()[0]).toMatch(/no longer running, so round 1 did not finish/);
    expect(clock_ms).toBeLessThan(REVIEW_WAIT_MS);
    expect(loops.get("owner/repo#7")).toMatchObject({ rounds: [], running: false });
  });
});

describe("endReview", () => {
  it("closes the reviewer and drops a round still running, so nothing is typed afterwards", async () => {
    reply = null;
    const { requestRoute, endRoute } = routes();
    await call(requestRoute, req(BODY));
    expect(await call(endRoute, req({ repo: "owner/repo", pr: 7 }))).toMatch(/Ended the review of owner\/repo#7 after 0 rounds/);
    expect(close).toHaveBeenCalledWith(REVIEWER);
    reply = "REVIEW VERDICT: LGTM (head aaaaaaa)";
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(typedToAuthor()).toEqual([]);
    expect(loops.size).toBe(0);
  });

  it("says so when the reviewer is still running after the close", async () => {
    close.mockImplementation(() => false);
    const { requestRoute, endRoute } = routes();
    await call(requestRoute, req(BODY));
    await roundsEnded(1);
    const message = await call(endRoute, req({ repo: "owner/repo", pr: 7 }));
    expect(message).toMatch(/could not be closed: it may still be running/);
    expect(message).not.toMatch(/and closed reviewer/);
  });

  it("refuses another session's loop, and a PR with none", async () => {
    const { requestRoute, endRoute } = routes();
    await call(requestRoute, req(BODY));
    await roundsEnded(1);
    expect(await call(endRoute, req({ repo: "owner/repo", pr: 7 }, OTHER))).toMatch(/Another session/);
    expect(await call(endRoute, req({ repo: "owner/repo", pr: 8 }))).toMatch(/No review of owner\/repo#8/);
    expect(close).not.toHaveBeenCalled();
  });
});

describe("a reviewer MulmoTerminal starts (requestReview without `reviewer`)", () => {
  const UNNAMED = { repo: "owner/repo", pr: 7 };

  it("starts the declared agent on the PR's head with the round as its first message, and types the result into the author", async () => {
    const answer = await call(routes().requestRoute, req(UNNAMED));
    expect(answer).toMatch(new RegExp(`Round 1 of owner/repo#7 was sent to reviewer session ${REVIEWER2}`));
    expect(startReviewer).toHaveBeenCalledTimes(1);
    const spec = startReviewer.mock.calls[0]?.[0];
    expect(spec).toMatchObject({ repo: "owner/repo", pr: 7, head: HEAD, agent: "codex", author: AUTHOR });
    expect(spec?.seed).toMatch(/^Review pull request #7 of owner\/repo at head a{40} .*Follow the team-review skill.* \[sendToSession nonce000\]$/);
    expect(send).not.toHaveBeenCalled();
    expect(loops.get("owner/repo#7")).toMatchObject({ reviewer: REVIEWER2, workspace: WORKSPACE });
    await roundsEnded(1);
    expect(typedToAuthor()[0]).toMatch(/Merge condition met/);
  });

  it("keeps the reviewer for the next round, moving its worktree to the new head before it is asked", async () => {
    reply = "REVIEW VERDICT: CHANGES REQUESTED (head aaaaaaa)\n- fix it";
    await call(routes().requestRoute, req(UNNAMED));
    await roundsEnded(1);
    pr = { open: true, head: NEXT, ci: "passing" };
    reply = "REVIEW VERDICT: LGTM (head bbbbbbb)";
    expect(await call(routes().requestRoute, req(UNNAMED))).toMatch(/Round 2 of owner\/repo#7 was sent/);
    expect(startReviewer).toHaveBeenCalledTimes(1);
    expect(moveReviewer).toHaveBeenCalledWith(expect.objectContaining({ workspace: WORKSPACE }), NEXT, expect.any(Function));
    const askedAt = send.mock.calls.findIndex(([session]) => session === REVIEWER2);
    expect(askedAt).toBeGreaterThanOrEqual(0);
    expect(moveReviewer.mock.invocationCallOrder[0]).toBeLessThan(send.mock.invocationCallOrder[askedAt] ?? 0);
    await roundsEnded(2);
  });

  it("asks nothing when the worktree cannot be moved, and leaves the loop free for another try", async () => {
    reply = "REVIEW VERDICT: CHANGES REQUESTED (head aaaaaaa)";
    await call(routes().requestRoute, req(UNNAMED));
    await roundsEnded(1);
    pr = { open: true, head: NEXT, ci: "passing" };
    moveReviewer.mockImplementation(async () => "could not fetch");
    expect(await call(routes().requestRoute, req(UNNAMED))).toMatch(/Could not move reviewer session .* could not fetch/);
    expect(send).not.toHaveBeenCalledWith(REVIEWER2, expect.anything(), expect.anything());
    expect(loops.get("owner/repo#7")?.running).toBe(false);
  });

  it("starts a new reviewer when the one it started has stopped, keeping the rounds counted so far", async () => {
    reply = "REVIEW VERDICT: CHANGES REQUESTED (head aaaaaaa)";
    await call(routes().requestRoute, req(UNNAMED));
    await roundsEnded(1);
    agent = undefined;
    startReviewer.mockImplementation(async () => {
      agent = "codex";
      spawned.recordSpawn(REVIEWER, AUTHOR);
      return { session: REVIEWER, workspace: WORKSPACE, clone: "/src/repo" };
    });
    pr = { open: true, head: NEXT, ci: "passing" };
    expect(await call(routes().requestRoute, req(UNNAMED))).toMatch(new RegExp(`Round 2 of owner/repo#7 was sent to reviewer session ${REVIEWER}`));
    expect(loops.get("owner/repo#7")?.reviewer).toBe(REVIEWER);
  });

  it("starts no second reviewer beside one that only lost its terminal here, and asks for its cell to be opened", async () => {
    reply = "REVIEW VERDICT: CHANGES REQUESTED (head aaaaaaa)";
    await call(routes().requestRoute, req(UNNAMED));
    await roundsEnded(1);
    unopened.add(REVIEWER2);
    pr = { open: true, head: NEXT, ci: "passing" };
    expect(await call(routes().requestRoute, req(UNNAMED))).toMatch(/still runs, but its terminal here was lost.*open its cell/);
    expect([startReviewer.mock.calls.length, moveReviewer.mock.calls.length]).toEqual([1, 0]);
  });

  it("tells the author to ask again without a reviewer when the one it started stops mid-round", async () => {
    reply = null;
    sleep = async () => {
      agent = undefined;
    };
    await call(routes().requestRoute, req(UNNAMED));
    await roundsEnded(1);
    expect(typedToAuthor()[0]).toMatch(/no longer running.*Call requestReview again without `reviewer`/);
  });

  it("says why when the reviewer cannot be started, and keeps no loop", async () => {
    startReviewer.mockImplementation(async () => "no local clone of owner/repo is known to MulmoTerminal");
    expect(await call(routes().requestRoute, req(UNNAMED))).toMatch(/Could not start a codex reviewer for owner\/repo#7: no local clone/);
    expect(loops.size).toBe(0);
    startReviewer.mockImplementation(async () => {
      throw new Error("spawn failed");
    });
    expect(await call(routes().requestRoute, req(UNNAMED))).toMatch(/spawn failed/);
    expect(loops.size).toBe(0);
  });

  it.each<[string, () => void, RegExp]>([
    ["a repository that declares no review", () => (settings = "owner/repo declares no review settings"), /declares no review settings/],
    ["a closed PR", () => (pr = { open: false, head: HEAD, ci: "passing" }), /is not open/],
    ["a PR gh cannot read", () => (pr = "no such PR"), /Could not read owner\/repo#7/],
  ])("starts nothing for %s", async (_label, arrange, reason) => {
    arrange();
    expect(await call(routes().requestRoute, req(UNNAMED))).toMatch(reason);
    expect(startReviewer).not.toHaveBeenCalled();
  });

  it("closes a reviewer that finished starting after endReview, and removes its worktree", async () => {
    let finish = (): void => undefined;
    startReviewer.mockImplementation(async () => {
      await new Promise<void>((resolve) => (finish = resolve));
      spawned.recordSpawn(REVIEWER2, AUTHOR);
      return { session: REVIEWER2, workspace: WORKSPACE, clone: "/src/repo" };
    });
    const { requestRoute, endRoute } = routes();
    const starting = call(requestRoute, req(UNNAMED));
    await vi.waitFor(() => expect(startReviewer).toHaveBeenCalled());
    expect(await call(endRoute, req(UNNAMED))).toMatch(/while its reviewer was starting/);
    expect(close).not.toHaveBeenCalled();
    finish();
    expect(await starting).toMatch(/ended while its reviewer was starting\. The reviewer was closed/);
    expect(close).toHaveBeenCalledWith(REVIEWER2);
    expect(dropWorkspace).toHaveBeenCalledWith(expect.objectContaining({ reviewer: REVIEWER2, workspace: WORKSPACE }));
    expect(loops.size).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("sends nothing when endReview lands while the worktree is being moved", async () => {
    reply = "REVIEW VERDICT: CHANGES REQUESTED (head aaaaaaa)";
    const { requestRoute, endRoute } = routes();
    await call(requestRoute, req(UNNAMED));
    await roundsEnded(1);
    pr = { open: true, head: NEXT, ci: "passing" };
    let finish = (): void => undefined;
    moveReviewer.mockImplementation(async () => {
      await new Promise<void>((resolve) => (finish = resolve));
      return null;
    });
    const moving = call(requestRoute, req(UNNAMED));
    await vi.waitFor(() => expect(moveReviewer).toHaveBeenCalled());
    await call(endRoute, req(UNNAMED));
    finish();
    expect(await moving).toMatch(/ended before its request was typed; nothing was sent/);
    expect(send).not.toHaveBeenCalledWith(REVIEWER2, expect.anything(), expect.anything());
  });

  it("closes a reviewer it started but cannot read, and leaves no loop", async () => {
    const { requestRoute } = routes();
    startReviewer.mockImplementation(async () => {
      spawned.recordSpawn(OTHER, AUTHOR);
      return { session: OTHER, workspace: WORKSPACE, clone: "/src/repo" };
    });
    unreadable.add(OTHER);
    close.mockImplementationOnce(() => false);
    expect(await call(requestRoute, req(UNNAMED))).toMatch(/cannot be read.*could not be closed/);
    // It may be at work there still.
    expect(dropWorkspace).not.toHaveBeenCalled();
    expect(await call(requestRoute, req(UNNAMED))).toMatch(/cannot be read/);
    expect(close).toHaveBeenCalledWith(OTHER);
    expect(dropWorkspace).toHaveBeenCalledWith(expect.objectContaining({ workspace: WORKSPACE }));
    expect(loops.size).toBe(0);
  });

  it("removes the worktree when endReview closes the reviewer, and keeps it while the reviewer still runs", async () => {
    await call(routes().requestRoute, req(UNNAMED));
    await roundsEnded(1);
    close.mockImplementation(() => false);
    expect(await call(routes().endRoute, req(UNNAMED))).toMatch(/may still be running/);
    expect(dropWorkspace).not.toHaveBeenCalled();
    loops.set("owner/repo#7", {
      ...{ repo: "owner/repo", pr: 7, author: AUTHOR, reviewer: REVIEWER2 },
      ...{ workspace: WORKSPACE, rounds: [], running: false, launches: 0 },
    });
    close.mockImplementation(() => true);
    expect(await call(routes().endRoute, req(UNNAMED))).toMatch(/closed reviewer session/);
    expect(dropWorkspace).toHaveBeenCalledWith(expect.objectContaining({ workspace: WORKSPACE }));
    expect(close.mock.invocationCallOrder.at(-1)).toBeLessThan(dropWorkspace.mock.invocationCallOrder[0] ?? 0);
  });

  it.each([
    ["removes", true],
    ["keeps", false],
  ])("%s the worktree when the author is gone and another session takes the PR, as its reviewer was closed or not", async (_what, isClosed) => {
    await call(routes().requestRoute, req(UNNAMED));
    await roundsEnded(1);
    running.delete(AUTHOR);
    spawned.recordSpawn(REVIEWER, OTHER);
    close.mockImplementation(() => isClosed);
    await call(routes().requestRoute, req(BODY, OTHER));
    expect(dropWorkspace).toHaveBeenCalledTimes(isClosed ? 1 : 0);
  });
});

describe("a reviewer held on the user mid-round", () => {
  it("tells the author once, naming the reviewer's cell, and still types the round's result when it answers", async () => {
    reply = null;
    let polls = 0;
    sleep = async () => {
      polls += 1;
      if (polls === 1) permissionPending.add(REVIEWER);
      if (polls === 4) {
        permissionPending.delete(REVIEWER);
        reply = "REVIEW VERDICT: LGTM (head aaaaaaa)";
      }
    };
    expect(await call(routes().requestRoute, req(BODY))).toMatch(/Round 1 of/);
    await roundsEnded(2);
    const [held, result] = typedToAuthor();
    expect(held).toMatch(new RegExp(`reviewer session ${REVIEWER} is waiting for the user .* round 1 is paused`));
    expect(result).toMatch(/Merge condition met/);
  });

  it("tells nothing when the reviewer is never held", async () => {
    await call(routes().requestRoute, req(BODY));
    await roundsEnded(1);
    expect(typedToAuthor().join("\n")).not.toMatch(/waiting for the user/);
  });

  it("says nothing about a hold once the loop has ended", async () => {
    reply = null;
    let typedIntoAuthor = 0;
    send.mockImplementation(async (session, _text, options) => {
      if (await options.blocked?.()) throw new InputBlockedError();
      if (session === AUTHOR) typedIntoAuthor += 1;
    });
    const { requestRoute, endRoute } = routes();
    expect(await call(requestRoute, req(BODY))).toMatch(/Round 1 of/);
    // The reviewer is held, and so is the author, so the notice waits to be delivered; the loop
    // ends while it waits, and the author is free again on the very next attempt.
    permissionPending.add(REVIEWER);
    permissionPending.add(AUTHOR);
    let sleeps = 0;
    sleep = async () => {
      sleeps += 1;
      if (sleeps !== 3) return;
      void call(endRoute, req({ repo: "owner/repo", pr: 7 }));
      permissionPending.delete(AUTHOR);
    };
    await vi.waitFor(() => expect(loops.size).toBe(0));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(typedIntoAuthor).toBe(0);
  });
});
