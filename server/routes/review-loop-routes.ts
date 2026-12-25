// The routes behind requestReview and endReview (#3409): the server runs one review round at a time
// between a session and the reviewer session it started, and types how each round ended into the
// author's session. The progress — which round, which head got which verdict — lives here, not in
// either agent's context. It never merges (#1183): it tells the author when the merge condition is met.
//
// Host tools before the plugin catch-all. Addressing is sendToSession's rule: a reviewer the caller
// names must be a session it started (routes/sessionAsk.ts), and the header naming the caller is an
// assertion. Left unnamed, the reviewer is MulmoTerminal's to start, on the PR's head (#3425).
import type { HoldNoticeDeps } from "./holdNotice.js";
import type { Express, Request, Response } from "express";
import type { ReviewerAgent, ReviewSettings } from "../../common/reviewSettings.js";
import { GivenUpError, InputBlockedError, mayBeTyped } from "../backends/remoteHost/terminalInput.js";
import { DELIVERY_RETRY_MS, deliverWhenFree, inputHeld } from "./deliverWhenFree.js";
import { isEndedUnasked, noteEndedUnasked } from "./reviewEnds.js";
import { noticingHold } from "./reviewerHold.js";
import { SESSION_HEADER, sessionIdFromHeader } from "../backends/files/presentPathRoot.js";
import type { PrReviewState } from "../git/pr-review-state.js";
import { messageOf } from "../errors.js";
import { createKeySerializer } from "../infra/async/serialize-per-key.js";
import type { SessionAskRouteDeps } from "./session-ask-routes.js";
import { addressRefusal, askTag, awaitReply, type ReplyWait } from "./sessionAsk.js";
import {
  loopKey,
  parseEndRequest,
  parseReviewRequest,
  REVIEW_WAIT_MINUTES,
  REVIEW_WAIT_MS,
  reviewPrompt,
  outcomeMessage,
  roundRefusal,
  reviewerRefusal,
  verdictFor,
  type ReviewLoop,
  type PrNow,
  type RoundOutcome,
  type ReviewTarget,
} from "./reviewLoop.js";

export interface ReviewerStart extends ReviewTarget {
  head: string;
  agent: ReviewerAgent;
  /** The author, recorded as the reviewer's starter so only it may address the reviewer. */
  author: string;
  /** The first round's request, which the reviewer starts on. */
  seed: string;
  /** The seed has been typed and submitted. */
  onSeedSent: () => void;
}

export interface StartedReviewer {
  session: string;
  workspace: string;
  /** What the worktree was made from. */
  clone: string;
}

/** The worktrees reviewers MulmoTerminal starts work in. Only a loop with a `workspace` has one. */
export interface ReviewWorkspaces {
  start: (spec: ReviewerStart) => Promise<StartedReviewer | string>;
  /** Takes the loop's worktree for one of this server's: the server before it made it. */
  adopt: (loop: ReviewLoop) => void;
  /** Puts the loop's worktree on `head` before a later round, unless it is wanted no more by then; why not, or null. */
  move: (loop: ReviewLoop, head: string, isWanted: () => boolean) => Promise<string | null>;
  /** Removes the loop's worktree, if it has one. Never throws. */
  drop: (loop: ReviewLoop) => Promise<void>;
}

/** Closes it, or null with nothing closed when what runs in it may be the user's. */
export type CloseIf = <T>(session: string, close: () => T | Promise<T>) => Promise<T | null>;

export interface ReviewLoopRouteDeps extends Omit<SessionAskRouteDeps, "isSettling">, HoldNoticeDeps {
  loops: Map<string, ReviewLoop>;
  /** After a loop was changed: it is to be there after a restart of the server. */
  saveLoops: () => void;
  /** The loops the server before this one left. */
  restoreLoops: () => Promise<ReviewLoop[]>;
  /** Whether it is known which sessions run; asks when it is not. */
  isSettled: () => Promise<boolean>;
  /** Asks tmux anew which sessions run, for one with no terminal here ends without telling; false when it did not answer. */
  lookAgain: () => Promise<boolean>;
  /** Tmux answered when it was last asked, by whomever. */
  isTold: () => boolean;
  /** Runs `close` when the reviewer itself is still in its session, or nothing is; null, with nothing closed, when what is there may be the user's.
   *  Only one from before this server is asked about. */
  closeIfOurs: CloseIf;
  /** The same, with one that was started here asked about too. */
  closeIfAlone: CloseIf;
  /** It has run since before this server, rather than been opened again, and since before `since`. */
  runsOn: (session: string, since?: number) => boolean;
  /** This server has opened it, or seen it opened, after its agent had ended. */
  isOpenedAnew: (session: string) => boolean;
  /** One that has ended is no session that still waits for a cell of its own. */
  retireReviewer: (session: string) => void;
  /** Where a session works that runs here. */
  dirOf: (session: string) => string | null;
  /** Makes `agentOf` know a reviewer that runs on from before. */
  adoptReviewer: (loop: ReviewLoop) => void;
  /** As `turnReader`, for one that may have ended since. */
  savedTurnReader: (session: string, agent: ReviewerAgent, dir?: string) => RoundRun["readTurn"];
  /** The repository's declared review settings, or why there are none to run a loop with. */
  settingsOf: (repo: string) => Promise<ReviewSettings | string>;
  prState: (repo: string, pr: number) => Promise<PrReviewState | string>;
  /** The session runs, with a terminal here or, after a restart of the server, without one. */
  isRunning: (session: string) => boolean;
  /** The agent a session running here is, or undefined when it is not running here. */
  agentOf: (session: string) => string | undefined;
  /** End the session and close its cell; false when it is not certain to be gone. */
  close: (session: string) => Promise<boolean>;
  workspaces: ReviewWorkspaces;
}

function callerOf(req: Request, res: Response, tool: string): string | null {
  const caller = sessionIdFromHeader(req.get(SESSION_HEADER));
  if (!caller) res.json({ message: `${tool} works only from a MulmoTerminal terminal.` });
  return caller ?? null;
}

interface RoundRun {
  loop: ReviewLoop;
  settings: ReviewSettings;
  head: string;
  sent: string;
  readTurn: Exclude<ReturnType<SessionAskRouteDeps["turnReader"]>, string>;
}

/** The reviewer's answer to `sent`, or why it could not be read. */
async function reviewerAnswer(deps: ReviewLoopRouteDeps, run: RoundRun, ended: () => boolean): Promise<ReplyWait | string> {
  try {
    return await awaitReply(run.sent, REVIEW_WAIT_MS, { readTurn: run.readTurn, sleep: deps.sleep, now: deps.now, isAborted: ended });
  } catch (err) {
    return messageOf(err);
  }
}

function outcomeOf(settings: ReviewSettings, wait: ReplyWait | string): RoundOutcome {
  if (typeof wait === "string") return { kind: "unread", reason: wait };
  if (wait.status === "aborted") return { kind: "gone" };
  return { kind: wait.status === "answered" ? "answered" : "unanswered", settings };
}

/** Its reviewer has ended. No page is to start it again by itself, in the folder its replacement needs. */
function retireEnded(deps: ReviewLoopRouteDeps, { reviewer, workspace }: ReviewLoop): void {
  if (reviewer !== "" && workspace !== null) deps.retireReviewer(reviewer);
}

/** From awaited to untold in one step, with no wait in it: what is saved never counts a round that it also awaits. */
function recordRound(deps: ReviewLoopRouteDeps, { loop, settings, head }: RoundRun, wait: ReplyWait | string): RoundOutcome {
  const outcome = outcomeOf(settings, wait);
  if (typeof wait !== "string" && wait.status !== "aborted")
    loop.rounds.push({ head, verdict: wait.status === "answered" ? verdictFor(wait.reply, head) : null });
  delete loop.awaited;
  delete loop.seedDue;
  loop.untold = outcome;
  if (outcome.kind === "gone") retireEnded(deps, loop);
  deps.saveLoops();
  return outcome;
}

/** Waits for the reviewer in the background, records the round and tells the author — unless the
 *  loop was ended meanwhile, when nobody is waiting for the result. A reviewer that stops running
 *  ends the wait at once rather than after the whole timeout. */
async function runRound(deps: ReviewLoopRouteDeps, run: RoundRun): Promise<void> {
  const { loop } = run;
  const key = loopKey(loop);
  const ended = (): boolean => deps.loops.get(key) !== loop;
  let answered = false;
  const nobodyReviews = (): boolean => ended() || deps.agentOf(loop.reviewer) === undefined;
  const watched = {
    ...run,
    readTurn: noticingHold(deps, loop, run.readTurn, () => answered || nobodyReviews(), {
      refresh: () => isKnownOf(deps, loop.reviewer),
      isKnown: () => isKnownNow(deps, loop.reviewer),
    }),
  };
  const wait = await reviewerAnswer(deps, watched, nobodyReviews);
  answered = true;
  if (ended()) return;
  await describeRound(deps, loop, recordRound(deps, run, wait));
}

/** The loop stays claimed until the PR was read, so a next round cannot append before this one is described. */
async function describeRound(deps: ReviewLoopRouteDeps, loop: ReviewLoop, outcome: RoundOutcome): Promise<void> {
  Object.assign(loop, { running: true, describing: true });
  const isCounted = outcome.kind === "answered" || outcome.kind === "unanswered";
  const pr = isCounted ? await deps.prState(loop.repo, loop.pr) : "";
  if (deps.loops.get(loopKey(loop)) !== loop) return;
  loop.running = false;
  delete loop.describing;
  await tellAuthor(deps, loop, outcome, typeof pr === "string" ? null : pr);
}

/** Whether it can be told if the session runs: of one with no terminal here only tmux says so. */
const isKnownNow = (deps: ReviewLoopRouteDeps, session: string): boolean => !deps.runsUnopened(session) || deps.isTold();

/** As `isKnownNow`, after tmux was asked anew. */
async function isKnownOf(deps: ReviewLoopRouteDeps, session: string): Promise<boolean> {
  if (deps.runsUnopened(session)) await deps.lookAgain();
  return isKnownNow(deps, session);
}

async function tellAuthor(deps: ReviewLoopRouteDeps, loop: ReviewLoop, outcome: RoundOutcome, now: PrNow | null): Promise<void> {
  const ended = (): boolean => deps.loops.get(loopKey(loop)) !== loop;
  const { launches } = loop;
  // It says what to do next, which the next round's request has settled: held while one is being made, gone once it is out.
  const superseded = (): boolean => ended() || loop.launches !== launches;
  const isOff = async (): Promise<boolean> => {
    await isKnownOf(deps, loop.reviewer);
    return superseded();
  };
  const text = (): string => outcomeMessage(loop, outcome, now, deps.agentOf(loop.reviewer) !== undefined);
  let offered = "";
  const offer = (): string => (offered = text());
  // It may wait for its turn at the terminal, and its reviewer end meanwhile: it is written anew then.
  // Nor is anything said of a reviewer while it cannot be told whether it runs.
  const movedSince = (): boolean => superseded() || !isKnownNow(deps, loop.reviewer) || loop.running || text() !== offered;
  const isOver = await deliverWhenFree(deps, loop.author, offer, { ended: isOff, movedSince }, "requestReview");
  // One that never got through is kept for the next server.
  if (!isOver || superseded()) return;
  delete loop.untold;
  deps.saveLoops();
}

/** The PR's loop, unless the session that ran it is no longer running here — a closed or crashed
 *  author would otherwise hold the PR until a restart. Dropping it abandons its round and closes its
 *  reviewer, which only that author could address. */
function liveLoop(deps: ReviewLoopRouteDeps, key: string): ReviewLoop | undefined {
  const loop = deps.loops.get(key);
  if (loop === undefined || deps.isRunning(loop.author)) return loop;
  endLoop(deps, loop);
  return undefined;
}

/** As `liveLoop`, with nothing ended: a request that names its reviewer may still be refused, and ends nothing then. */
function liveLoopNow(deps: ReviewLoopRouteDeps, key: string): ReviewLoop | undefined {
  const loop = deps.loops.get(key);
  return loop !== undefined && deps.isRunning(loop.author) ? loop : undefined;
}

function endLoop(deps: ReviewLoopRouteDeps, loop: ReviewLoop): void {
  deps.loops.delete(loopKey(loop));
  void endReviewer(deps, loop);
}

const closeIfOf = (deps: ReviewLoopRouteDeps, loop: ReviewLoop): CloseIf => (isEndedUnasked(loop) ? deps.closeIfAlone : deps.closeIfOurs);

// The next reviewer of a pull request is started only once the last one is gone, or known to stay.
const inTurn = createKeySerializer();

/** Closes the loop's reviewer and removes its worktree; why it could not be closed, or null. Its worktree stays then, since it
 *  may still be at work there. A loop whose first reviewer is still starting names none yet (""), and that start ends its own
 *  reviewer once it sees the loop gone. */
const endReviewer = (deps: ReviewLoopRouteDeps, loop: ReviewLoop): Promise<string | null> =>
  inTurn(loopKey(loop), () => endNow(deps, loop, closeIfOf(deps, loop)));

async function endNow(deps: ReviewLoopRouteDeps, loop: ReviewLoop, closeIf: CloseIf): Promise<string | null> {
  // The loop may name it no more once that is done.
  const { reviewer } = loop;
  const left = reviewer === "" ? null : await whyNotClosed(deps, reviewer, closeIf);
  if (left === null) await deps.workspaces.drop(loop);
  else console.error(`[requestReview] reviewer session ${reviewer} of ${loopKey(loop)} was not closed: ${left}`);
  return left;
}

async function whyNotClosed(deps: ReviewLoopRouteDeps, reviewer: string, closeIf: CloseIf): Promise<string | null> {
  try {
    const isClosed = await closeIf(reviewer, () => deps.close(reviewer));
    if (isClosed === null) return "the user may be at work in its session, beside it or since it ended. Ask the user whether its cell can be closed.";
    return isClosed ? null : "it may still be running. Close its cell by hand.";
  } catch (err) {
    return messageOf(err);
  }
}

type Checked = { settings: ReviewSettings; head: string };
/** The loop a request found. `openedAnew`: how many it had noted by then, for whoever was in those sessions asked for the round, which nobody that came
 *  later did. A launch since begins that list anew. */
interface Asked {
  loop: ReviewLoop | undefined;
  openedAnew: number;
  launches: number;
}
const askedOf = (loop: ReviewLoop | undefined): Asked => ({ loop, openedAnew: loop?.openedAnew?.length ?? 0, launches: loop?.launches ?? 0 });
type NamedRequest = ReviewTarget & { reviewer: string };

/** The settings and the open PR's head, unless the loop already on it refuses this round. `reviewer`
 *  is the one the round would go to: the loop's own when MulmoTerminal is starting a new one. */
async function prCheck(deps: ReviewLoopRouteDeps, caller: string, request: NamedRequest, settings: ReviewSettings): Promise<string | Checked> {
  const pr = await deps.prState(request.repo, request.pr);
  if (typeof pr === "string") return `Could not read ${request.repo}#${request.pr}: ${pr}`;
  if (!pr.open) return `${request.repo}#${request.pr} is not open.`;
  const loopRefusal = roundRefusal(liveLoop(deps, loopKey(request)), { author: caller, reviewer: request.reviewer, head: pr.head }, settings);
  return loopRefusal ?? { settings, head: pr.head };
}

/** Everything that must hold before a round is sent to a reviewer the caller named, or the refusal. */
async function roundCheck(deps: ReviewLoopRouteDeps, caller: string, request: NamedRequest): Promise<string | Checked> {
  const refusal = addressRefusal(caller, request.reviewer, deps.spawned.parentOf);
  if (refusal !== null) return refusal;
  const settings = await deps.settingsOf(request.repo);
  if (typeof settings === "string") return settings;
  const agent = deps.agentOf(request.reviewer);
  if (agent !== settings.reviewer) {
    const running = agent === undefined ? "is not running here" : `runs ${agent}`;
    return `${request.repo} declares ${settings.reviewer} as its reviewer, but session ${request.reviewer} ${running}.`;
  }
  return prCheck(deps, caller, request, settings);
}

const unsubmittedNote = (err: unknown): string =>
  err instanceof InputBlockedError
    ? "It is not submitted yet, though: a dialog opened there before the Enter. Ask the user to answer it, and then to press Enter on the request in that reviewer's input box."
    : "It is not certain that it was submitted, though: if the request is still in that reviewer's input box, ask the user to press Enter there.";

function sendFailure(reviewer: string, err: unknown): string {
  if (err instanceof InputBlockedError)
    return `Reviewer session ${reviewer} is waiting on a question dialog, a permission prompt or a screen of its start, or is still to get its first prompt; nothing was sent.`;
  return `Could not send to reviewer session ${reviewer}: ${messageOf(err)}`;
}

/** Marks the PR's loop as running, asked again with no await before it: two calls that both passed
 *  roundCheck while it read gh must not both send a round. Once the loop the request found has
 *  ended, so has the request, whose caller may be gone too. */
function claimRound(deps: ReviewLoopRouteDeps, caller: string, request: NamedRequest, checked: Checked, asked: Asked): ReviewLoop | string {
  const key = loopKey(request);
  if (asked.loop !== undefined && deps.loops.get(key) !== asked.loop) return `The review of ${request.repo}#${request.pr} ended meanwhile; nothing was sent.`;
  const existing = liveLoop(deps, key);
  const refusal =
    roundRefusal(existing, { author: caller, reviewer: request.reviewer, head: checked.head }, checked.settings) ??
    reviewerRefusal(deps.loops.values(), request, request.reviewer);
  if (refusal !== null) return refusal;
  const loop = existing ?? {
    repo: request.repo,
    pr: request.pr,
    author: caller,
    reviewer: request.reviewer,
    workspace: null,
    rounds: [],
    running: false,
    launches: 0,
  };
  loop.running = true;
  deps.loops.set(key, loop);
  return loop;
}

/** A reviewer started for a round that will not run: closed, and its worktree removed. Says what became of it. */
async function abandonReviewer(deps: ReviewLoopRouteDeps, loop: ReviewLoop, started: StartedReviewer): Promise<string> {
  const left = await endNow(deps, { ...loop, reviewer: started.session, workspace: started.workspace }, closeIfOf(deps, loop));
  return left === null ? "The reviewer was closed." : `Reviewer session ${started.session} could not be closed: ${left}`;
}

/** A claim given back: a loop that never ran a round goes, so the next request starts clean. */
function releaseClaim(deps: ReviewLoopRouteDeps, loop: ReviewLoop): void {
  loop.running = false;
  if (loop.launches === 0 && loop.workspace === null && deps.loops.get(loopKey(loop)) === loop) deps.loops.delete(loopKey(loop));
}

const roundText = (deps: ReviewLoopRouteDeps, loop: ReviewLoop, checked: Checked): string =>
  `${reviewPrompt({ repo: loop.repo, pr: loop.pr, head: checked.head, round: loop.rounds.length + 1, maxRounds: checked.settings.maxRounds, skill: checked.settings.skill })}${askTag(deps.nonce())}`;

/** The round is with the reviewer: wait for it in the background, and tell the caller so. */
function launch(
  deps: ReviewLoopRouteDeps,
  loop: ReviewLoop,
  checked: Checked & { asked: Asked },
  sent: string,
  readTurn: RoundRun["readTurn"],
  isWith = "was sent to",
): string {
  const round = loop.rounds.length + 1;
  const { asked } = checked;
  const since = loop.openedAnew?.slice(loop.launches === asked.launches ? asked.openedAnew : 0) ?? [];
  loop.launches += 1;
  delete loop.openedAnew;
  if (since.length > 0) loop.openedAnew = since;
  const dir = deps.dirOf(loop.reviewer);
  Object.assign(
    loop,
    { agent: checked.settings.reviewer, lastSent: sent, awaited: { head: checked.head, askedOf: loop.reviewer, sent, settings: checked.settings } },
    dir === null ? {} : { dir },
  );
  deps.saveLoops();
  deps.spawned.rememberSent(loop.reviewer, sent);
  runRound(deps, { loop, settings: checked.settings, head: checked.head, sent, readTurn }).catch((err: unknown) =>
    console.error(`[requestReview] round ${round} of ${loopKey(loop)} failed: ${messageOf(err)}`),
  );
  return `Round ${round} of ${loop.repo}#${loop.pr} ${isWith} reviewer session ${loop.reviewer}. How it ends will be typed into this session (the reviewer has up to ${REVIEW_WAIT_MINUTES} minutes); you do not need to wait or poll.`;
}

/** A round for a reviewer that is already running: its worktree, if MulmoTerminal made one, is moved
 *  to the head first, then the request is typed in. */
async function sendRound(deps: ReviewLoopRouteDeps, caller: string, request: NamedRequest, asked: Asked): Promise<string> {
  const checked = await roundCheck(deps, caller, request);
  if (typeof checked === "string") return checked;
  if (deps.runsUnopened(request.reviewer))
    return `Reviewer session ${request.reviewer} still runs, but its terminal here was lost, so nothing can be typed into it. Ask the user to open its cell, then request the review again.`;
  const readTurn = deps.turnReader(request.reviewer);
  if (typeof readTurn === "string") return readTurn;
  // Its session may have been opened anew since that was asked.
  const loop = addressRefusal(caller, request.reviewer, deps.spawned.parentOf) ?? claimRound(deps, caller, request, checked, asked);
  if (typeof loop === "string") return loop;
  // Its reviewer may also have ended meanwhile, and somebody else opened that session.
  const dropped = (): boolean => deps.loops.get(loopKey(loop)) !== loop || loop.reviewer !== request.reviewer;
  const moved = loop.workspace === null ? null : await deps.workspaces.move(loop, checked.head, () => !dropped());
  if (moved !== null) {
    loop.running = false;
    return `Could not move reviewer session ${request.reviewer} to ${checked.head}: ${moved}`;
  }
  const droppedText = `The review of ${loop.repo}#${loop.pr} ended before its request was typed; nothing was sent.`;
  const giveUp = (why: string): string => {
    loop.running = false;
    return why;
  };
  if (dropped()) return giveUp(droppedText);
  const sent = roundText(deps, loop, checked);
  // Ended since the paste: nobody waits for a result any more, though the reviewer may have been asked for one.
  const awaited = (isWith?: string, note = ""): string =>
    dropped()
      ? giveUp(
          `The review of ${loop.repo}#${loop.pr} ended while its request was being typed, so no result will come. The reviewer may still have received it.`,
        )
      : `${launch(deps, loop, { ...checked, asked }, sent, readTurn, isWith)}${note}`;
  try {
    await deps.send(loop.reviewer, sent, { blocked: async () => inputHeld(deps, loop.reviewer), isGivenUp: dropped });
  } catch (err) {
    // The reviewer may be at work on it, or will be once the user presses Enter: a second request would go in beside it.
    if (mayBeTyped(err)) return awaited("is awaited from", ` ${unsubmittedNote(err)}`);
    return giveUp(err instanceof GivenUpError ? droppedText : sendFailure(request.reviewer, err));
  }
  return awaited();
}

/** The loop's reviewer, started and written into it, or why there is none. One that no round will come of is ended before the
 *  next one of the pull request has its turn. */
async function startReviewer(deps: ReviewLoopRouteDeps, loop: ReviewLoop, spec: ReviewerStart): Promise<{ readTurn: RoundRun["readTurn"] } | string> {
  const name = `${spec.repo}#${spec.pr}`;
  const isWanted = (): boolean => deps.loops.get(loopKey(loop)) === loop;
  // It waited for the reviewer before to be closed.
  if (!isWanted()) return `The review of ${name} ended before its reviewer was started.`;
  const started = await deps.workspaces.start(spec).catch((err: unknown) => messageOf(err));
  if (typeof started === "string") return `Could not start a ${spec.agent} reviewer for ${name}: ${started}`;
  // endReview, or another session taking over from a gone author, may have dropped the loop during
  // the start: nothing would ever end a reviewer started for it, so it is ended here.
  if (!isWanted()) return `The review of ${name} ended while its reviewer was starting. ${await abandonReviewer(deps, loop, started)}`;
  const readTurn = deps.turnReader(started.session);
  if (typeof readTurn === "string") return `${readTurn} ${await abandonReviewer(deps, loop, started)}`;
  Object.assign(loop, { reviewer: started.session, workspace: started.workspace, clone: started.clone });
  return { readTurn };
}

function noteSeedSent(deps: ReviewLoopRouteDeps, loop: ReviewLoop): void {
  delete loop.seedDue;
  if (loop.awaited !== undefined) deps.saveLoops();
}

/** A round for a reviewer MulmoTerminal starts now, on the PR's head in a worktree of its own, with
 *  the request as its first message. A loop whose reviewer stopped is kept for its
 *  rounds. */
async function startRound(deps: ReviewLoopRouteDeps, caller: string, request: ReviewTarget, asked: Asked): Promise<string> {
  const stale = asked.loop;
  const settings = await deps.settingsOf(request.repo);
  if (typeof settings === "string") return settings;
  const named = { ...request, reviewer: stale?.reviewer ?? "" };
  const checked = await prCheck(deps, caller, named, settings);
  if (typeof checked === "string") return checked;
  const loop = claimRound(deps, caller, named, checked, asked);
  if (typeof loop === "string") return loop;
  retireEnded(deps, loop);
  const sent = roundText(deps, loop, checked);
  const spec = { ...request, head: checked.head, agent: settings.reviewer, author: caller, seed: sent, onSeedSent: () => noteSeedSent(deps, loop) };
  loop.seedDue = true;
  const started = await inTurn(loopKey(loop), () => startReviewer(deps, loop, spec));
  if (typeof started !== "string") return launch(deps, loop, { ...checked, asked }, sent, started.readTurn);
  delete loop.seedDue;
  releaseClaim(deps, loop);
  return started;
}

/** The reviewer the PR's loop already has and that is still running. */
const currentReviewer = (deps: ReviewLoopRouteDeps, loop: ReviewLoop | undefined): string | null =>
  loop === undefined || deps.agentOf(loop.reviewer) === undefined ? null : loop.reviewer;

interface Settling {
  isOn: boolean;
}

const NOT_SETTLED = "MulmoTerminal has just started and is still taking up the reviews of before; nothing was done. Call this again in a minute.";

/** Its reviewer did not live to see this server, and whoever is in its session now is the user's: nothing here names it any more. The
 *  worktree is left for the next reviewer of the pull request, so no page is to open the old one there by itself. */
function detachReviewer(deps: ReviewLoopRouteDeps, fromBefore: FromBefore, loop: ReviewLoop): void {
  forgetReviewer(deps, fromBefore, loop.reviewer);
  retireEnded(deps, loop);
  Object.assign(loop, { reviewer: "", workspace: null });
  deps.saveLoops();
}

/** The server went down before it had typed the request, so nobody will: that round was none, and its reviewer goes. */
function endUnasked(deps: ReviewLoopRouteDeps, loop: ReviewLoop): void {
  void endReviewer(deps, { ...loop });
  loop.running = false;
  delete loop.awaited;
  delete loop.seedDue;
  Object.assign(loop, { reviewer: "", workspace: null });
  loop.untold = { kind: "gone" };
  deps.saveLoops();
}

/** What this server took over from the ones before it. For as long as it runs: a loop that was ended may still be having its reviewer
 *  closed, and one that was not closed can be addressed by its author. */
interface FromBefore {
  loops: Set<ReviewLoop>;
  reviewers: Set<string>;
}

/** Its author no longer addresses it, unless a review that was asked for here goes on with it. */
function forgetReviewer(deps: ReviewLoopRouteDeps, fromBefore: FromBefore, reviewer: string): void {
  if ([...deps.loops.values()].some((loop) => loop.reviewer === reviewer && !fromBefore.loops.has(loop))) return;
  fromBefore.reviewers.delete(reviewer);
  deps.spawned.forget(reviewer);
}

/** The agent that was in the session is gone, and whoever is in it now is not the one a loop of before names, the reviewers it was given
 *  since included. A loop that was made here goes by the session alone, but a later server is told; so it is with every loop while it is
 *  not yet known who runs on. */
function openedAnew(deps: ReviewLoopRouteDeps, fromBefore: FromBefore, session: string, isSettling: boolean): void {
  if (fromBefore.reviewers.has(session)) forgetReviewer(deps, fromBefore, session);
  const noted = [...deps.loops.values()].filter(
    (loop) => (loop.author === session || loop.reviewer === session) && (isSettling || !fromBefore.loops.has(loop)),
  );
  noted.forEach((loop) => (loop.openedAnew = [...(loop.openedAnew ?? []), session]));
  if (noted.length > 0) deps.saveLoops();
  if (isSettling) return;
  fromBefore.loops.forEach((loop) => {
    if (loop.reviewer === session) detachReviewer(deps, fromBefore, loop);
    if (loop.author !== session) return;
    forgetReviewer(deps, fromBefore, loop.reviewer);
    noteEndedUnasked(loop);
    if (deps.loops.get(loopKey(loop)) === loop) endLoop(deps, loop);
  });
}

/** To be addressed by its author again. */
function recallReviewer(deps: ReviewLoopRouteDeps, fromBefore: FromBefore, loop: ReviewLoop): void {
  fromBefore.reviewers.add(loop.reviewer);
  deps.spawned.recordSpawn(loop.reviewer, loop.author);
  if (loop.lastSent !== undefined) deps.spawned.rememberSent(loop.reviewer, loop.lastSent);
}

/** Goes on with one the server before left: waits for the answer to its round again, or tells what it had not told yet. */
function resumeLoop(deps: ReviewLoopRouteDeps, fromBefore: FromBefore, loop: ReviewLoop): void {
  const { savedAt } = loop;
  delete loop.savedAt;
  const runsOn = (session: string): boolean => deps.runsOn(session, savedAt) && !loop.openedAnew?.includes(session);
  if (runsOn(loop.reviewer)) {
    // This server's own again: to be moved to the next head, and closed.
    deps.workspaces.adopt(loop);
    deps.adoptReviewer(loop);
  } else if (loop.reviewer !== "") detachReviewer(deps, fromBefore, loop);
  // Its author is gone, and with it whom the review was for: whoever opened that session again did not ask for one.
  if (!runsOn(loop.author)) return endLoop(deps, loop);
  if (loop.seedDue && loop.reviewer !== "") endUnasked(deps, loop);
  if (loop.reviewer !== "") recallReviewer(deps, fromBefore, loop);
  const { awaited } = loop;
  if (awaited !== undefined) {
    // It may have answered before it ended.
    const readTurn = deps.savedTurnReader(awaited.askedOf, awaited.settings.reviewer, loop.dir);
    runRound(deps, { loop, ...awaited, readTurn }).catch((err: unknown) =>
      console.error(`[requestReview] ${loopKey(loop)} could not go on: ${messageOf(err)}`),
    );
  } else if (loop.untold !== undefined) {
    describeRound(deps, loop, loop.untold).catch((err: unknown) => console.error(`[requestReview] ${loopKey(loop)} could not be told of: ${messageOf(err)}`));
  }
}

/** Once at the start of the server. Resolves when every loop is taken up or ended; `settling` is on until then. */
async function resumeLoops(deps: ReviewLoopRouteDeps, fromBefore: FromBefore, settling: Settling): Promise<void> {
  settling.isOn = true;
  try {
    const left = await deps.restoreLoops();
    left.forEach((loop) => fromBefore.loops.add(loop));
    // A page may have been faster than the file.
    left.flatMap(({ author, reviewer }) => [author, reviewer].filter(deps.isOpenedAnew)).forEach((session) => openedAnew(deps, fromBefore, session, true));
    while (left.length > 0 && !(await deps.isSettled())) await deps.sleep(DELIVERY_RETRY_MS);
    left.forEach((loop) => resumeLoop(deps, fromBefore, loop));
  } finally {
    settling.isOn = false;
  }
}

function mountRequest(app: Express, deps: ReviewLoopRouteDeps, fromBefore: FromBefore, settling: Settling): void {
  app.post("/api/plugin/requestReview", async (req, res) => {
    const request = parseReviewRequest(req.body);
    if (!request.ok) return res.json({ message: `requestReview: ${request.error}` });
    const caller = callerOf(req, res, "requestReview");
    if (caller === null) return;
    if (settling.isOn) return res.json({ message: NOT_SETTLED });
    const target = { repo: request.repo, pr: request.pr };
    const asked = askedOf((request.reviewer ? liveLoopNow : liveLoop)(deps, loopKey(target)));
    const mayRun = request.reviewer ?? asked.loop?.reviewer ?? "";
    if (!(await isKnownOf(deps, mayRun)))
      return res.json({
        message: `Whether reviewer session ${mayRun} still runs cannot be told now, so nothing was sent. Request the review again in a minute.`,
      });
    const reviewer = request.reviewer ?? currentReviewer(deps, asked.loop);
    if (reviewer !== null) return res.json({ message: await sendRound(deps, caller, { ...target, reviewer }, asked) });
    // Another takes its place, after which no loop names it any more.
    if (asked.loop !== undefined && fromBefore.loops.has(asked.loop)) fromBefore.reviewers.add(asked.loop.reviewer);
    const message = await startRound(deps, caller, target, asked);
    return res.json({ message });
  });
}

function mountEnd(app: Express, deps: ReviewLoopRouteDeps, settling: Settling): void {
  app.post("/api/plugin/endReview", async (req, res) => {
    const request = parseEndRequest(req.body);
    if (!request.ok) return res.json({ message: `endReview: ${request.error}` });
    const caller = callerOf(req, res, "endReview");
    if (caller === null) return;
    if (settling.isOn) return res.json({ message: NOT_SETTLED });
    const key = loopKey(request);
    const loop = deps.loops.get(key);
    if (loop === undefined) return res.json({ message: `No review of ${request.repo}#${request.pr} is running.` });
    if (loop.author !== caller) return res.json({ message: `Another session is running the review of ${loop.repo}#${loop.pr}.` });
    deps.loops.delete(key);
    const isStarting = loop.running && loop.seedDue && loop.awaited === undefined;
    // The answer of one that has ended may still be looked for, or a round be on its way to it.
    const hadEnded = `Ended the review of ${loop.repo}#${loop.pr} after ${loop.rounds.length} rounds. Its reviewer had ended already.`;
    if (loop.reviewer === "" && !isStarting) return res.json({ message: hadEnded });
    if (loop.reviewer === "")
      return res.json({ message: `Ended the review of ${loop.repo}#${loop.pr} while its reviewer was starting; it is closed as it starts.` });
    const { reviewer } = loop;
    const left = await endReviewer(deps, loop);
    if (left !== null)
      return res.json({ message: `Ended the review of ${loop.repo}#${loop.pr}, but reviewer session ${reviewer} could not be closed: ${left}` });
    // Somebody else came to be in its session before its turn to be closed.
    if (loop.reviewer !== reviewer) return res.json({ message: hadEnded });
    return res.json({ message: `Ended the review of ${loop.repo}#${loop.pr} after ${loop.rounds.length} rounds and closed reviewer session ${reviewer}.` });
  });
}

export interface SavedReviews {
  /** Goes on with the loops of the server before, once this one has its address. */
  resume: () => Promise<void>;
  /** They are still being taken up. Whoever starts, ends or closes a session one of them may name has to wait. */
  isSettling: () => boolean;
  /** The session was started, rather than attached to. */
  openedAnew: (session: string) => void;
}

export function mountReviewLoopRoutes(app: Express, deps: ReviewLoopRouteDeps): SavedReviews {
  // An author and a reviewer that run on from before would be taken for gone until it is known which sessions run.
  const settling: Settling = { isOn: false };
  const fromBefore: FromBefore = { loops: new Set(), reviewers: new Set() };
  mountRequest(app, deps, fromBefore, settling);
  mountEnd(app, deps, settling);
  return {
    resume: () => resumeLoops(deps, fromBefore, settling),
    isSettling: () => settling.isOn,
    openedAnew: (session) => openedAnew(deps, fromBefore, session, settling.isOn),
  };
}
