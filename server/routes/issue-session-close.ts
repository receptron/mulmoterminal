// Closing a startIssueSession implementer (#3428): its reviewers, its cell, then its worktree. Shared by
// closeIssueSession and the watch, which closes one once its PR is merged or closed. Host tool, before
// the plugin catch-all; the caller is the broker's header, an assertion rather than a credential.
import type { Express } from "express";
import { SESSION_HEADER, sessionIdFromHeader } from "../backends/files/presentPathRoot.js";
import { issueKey } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import type { IssueSession } from "./issueSessions.js";
import { closeRefusal, closeSummary, isLeft, parseCloseRequest, type CloseResult, type WorktreeOutcome } from "./issueSessionClose.js";
import type { CloseIf } from "./review-loop-routes.js";
import type { ReviewLoop } from "./reviewLoop.js";
import { noteEndedUnasked } from "./reviewEnds.js";

export interface IssueSessionCloseDeps {
  sessions: Map<string, IssueSession>;
  loops: Map<string, ReviewLoop>;
  /** End the session and close its cell. `ended` is false when its tmux session is still there; `wasKilled` is true only when this
   *  ended it, for a tmux that does not answer shows no session either. */
  close: (session: string) => { ended: boolean; wasKilled: boolean };
  /** As for the review loops: null, with nothing closed, when what runs in a reviewer's session may be the user's. */
  closeIfOurs: CloseIf;
  /** The same for one that was started here too: nobody asked for this close, nor is the work over. */
  closeIfAlone: CloseIf;
  /** It is certain that nothing of the session is left: its worktree may go only then. */
  isGone: (session: string) => Promise<boolean>;
  /** It was told to end, and still runs. */
  isEnding: (session: string) => boolean;
  /** Looks again which sessions run; false when that cannot be told now. */
  lookAtSessions: () => Promise<boolean>;
  /** It was closed as `finished` says, or is still at work when that says nothing, but for what `left` says. */
  noteClosed: (entry: IssueSession, left: string | null) => Promise<void>;
  /** The queue is about to go on in it: nothing of it is closed then. */
  goesOnIn: (session: string) => Promise<boolean>;
  /** Takes up the implementers of the server before this one, or says why that cannot be done now. */
  takeStock: () => Promise<string | null>;
  /** The issues, by key, whose implementer is being closed: none is started on them meanwhile. */
  closing: Map<string, Promise<void>>;
  /** The closes whose implementer was at work until then, each with the key of its issue: it holds its place until they are over. */
  leaving: Map<symbol, string>;
  /** An implementer after this one works, or is about to, in the same worktree. */
  isTakenOver: (entry: IssueSession) => boolean;
  /** The work of an implementer after this one is in the same worktree, and can still go on. */
  isWorktreeNeeded: (entry: IssueSession) => Promise<boolean>;
  /** Removes a closed reviewer's worktree, as endReview does. Never throws. */
  dropWorkspace: (loop: ReviewLoop) => Promise<void>;
  removeWorktree: (of: Pick<IssueSession, "worktree" | "branch" | "repo">) => Promise<WorktreeOutcome>;
}

const NOT_CLOSED = { isClosed: false, wasKilled: false } as const;

/** `isClosed` once it is certain that nothing of it is left; `wasKilled` when this ended it, certain or not. */
async function closeOne(deps: IssueSessionCloseDeps, session: string, closeIf?: CloseIf): Promise<{ isClosed: boolean; wasKilled: boolean }> {
  try {
    const close = (): ReturnType<IssueSessionCloseDeps["close"]> => deps.close(session);
    const { ended, wasKilled } = (closeIf ? await closeIf(session, close) : close()) ?? { ended: false, wasKilled: false };
    if (!ended) return NOT_CLOSED;
    if (await deps.isGone(session)) return { isClosed: true, wasKilled };
    return { isClosed: false, wasKilled: wasKilled && !deps.isEnding(session) };
  } catch (err) {
    console.error(`[closeIssueSession] could not close session ${session}: ${messageOf(err)}`);
    return NOT_CLOSED;
  }
}

/** Implementers whose work is over and that were gone already, or that a close was tried of, in vain or without certainty. By the next one the user may
 *  have opened it again, and nothing tells that from one that never ended: so it is closed only when nothing of it is left. */
const maybeTheUsers = new WeakSet<IssueSession>();

type WhoseReviews = Pick<IssueSession, "session">;

/** The reviewers a close could not end. */
const stillOpen = new WeakMap<WhoseReviews, ReviewLoop[]>();

/** The review loops the implementer ran, ended, and their reviewers closed with their worktrees. A
 *  loop whose reviewer is still starting names none yet (""); that start ends its reviewer itself
 *  once it sees the loop gone. A reviewer that could not be closed is tried again with the
 *  implementer, whose loop is over all the same. */
async function closeReviewers(deps: IssueSessionCloseDeps, implementer: WhoseReviews, closeIf?: CloseIf): Promise<{ closed: string[]; left: string[] }> {
  const authored = [...deps.loops].filter(([, loop]) => loop.author === implementer.session);
  authored.forEach(([key]) => deps.loops.delete(key));
  const triedBefore = stillOpen.get(implementer) ?? [];
  const started = [...triedBefore, ...authored.map(([, loop]) => loop)].filter((loop) => loop.reviewer !== "");
  // As with the implementer: what still runs in one that was tried before may be the user's. By the session, for a later
  // round may have had the same reviewer.
  const triedSessions = new Set(triedBefore.map((loop) => loop.reviewer));
  const isKept = async (reviewer: string): Promise<boolean> => closeIf !== undefined && triedSessions.has(reviewer) && !(await deps.isGone(reviewer));
  const closeReviewer = async (reviewer: string): Promise<boolean> => !(await isKept(reviewer)) && (await closeOne(deps, reviewer, closeIf)).isClosed;
  const reviewers = [...new Set(started.map((loop) => loop.reviewer))];
  const areClosed = await Promise.all(reviewers.map(closeReviewer));
  const closedSessions = reviewers.filter((_, index) => areClosed[index]);
  const closed = started.filter((loop) => closedSessions.includes(loop.reviewer));
  const left = started.filter((loop) => !closed.includes(loop));
  // Two of one pull request share a worktree.
  const isEmpty = ({ workspace }: ReviewLoop): boolean => !left.some((other) => other.workspace === workspace);
  await Promise.all(closed.filter(isEmpty).map((loop) => deps.dropWorkspace(loop)));
  stillOpen.set(implementer, left);
  return { closed: closedSessions, left: reviewers.filter((reviewer) => !closedSessions.includes(reviewer)) };
}

/** For work that goes on in that session: its next agent knows nothing of the reviews the last one asked for. */
export async function endReviewsOf(deps: IssueSessionCloseDeps, session: string): Promise<void> {
  // All of them first: also the one that is left out next may be having another reviewer started.
  [...deps.loops.values()].filter((loop) => loop.author === session).forEach(noteEndedUnasked);
  // Whoever opened a reviewer's session again since works there, in its folder.
  [...deps.loops].filter(([, loop]) => loop.author === session && loop.openedAnew?.includes(loop.reviewer)).forEach(([key]) => deps.loops.delete(key));
  const { left } = await closeReviewers(deps, { session }, deps.closeIfAlone);
  if (left.length > 0) console.error(`[issue-queue] reviewers of session ${session} were not closed: ${left.join(", ")}`);
}

async function worktreeAfterClose(deps: IssueSessionCloseDeps, entry: IssueSession): Promise<WorktreeOutcome> {
  try {
    if (deps.isTakenOver(entry)) return { removed: false, reason: "another implementer works in it now" };
    if (await deps.isWorktreeNeeded(entry)) return { removed: false, reason: "the work of a later implementer is in it" };
    return await deps.removeWorktree(entry);
  } catch (err) {
    return { removed: false, reason: messageOf(err) };
  }
}

export interface CloseHow {
  isForced?: boolean;
  /** It was at work until its end was seen, just now. One that is still at work needs no word of it. */
  holdsPlace?: boolean;
  /** It was not there when its end was seen: whatever runs in its session is the user's. */
  isAbsent?: boolean;
}

/** One after the other for one issue: an implementer that ended and the one after it share the issue's place and its worktree. */
export async function closeImplementer(
  deps: IssueSessionCloseDeps,
  entry: IssueSession,
  { isForced = false, holdsPlace = false, isAbsent = false }: CloseHow = {},
): Promise<CloseResult> {
  const key = issueKey(entry);
  const place = Symbol(key);
  if (holdsPlace) deps.leaving.set(place, key);
  if (isAbsent) maybeTheUsers.add(entry);
  // Asked when its turn comes: the close before it may have failed, and then the implementer is at work again.
  const closeInTurn = (): Promise<CloseResult> => {
    if (entry.finished === null) deps.leaving.set(place, key);
    return closeNow(deps, entry, isForced);
  };
  const before = deps.closing.get(key);
  const close = before === undefined ? closeInTurn() : before.then(() => (deps.sessions.has(entry.session) ? closeInTurn() : CLOSED_ALREADY));
  const over = close.then(
    () => undefined,
    () => undefined,
  );
  deps.closing.set(key, over);
  try {
    return await close;
  } finally {
    if (deps.closing.get(key) === over) deps.closing.delete(key);
    deps.leaving.delete(place);
  }
}

const CLOSED_ALREADY: CloseResult = {
  ...{ reviewersClosed: [], reviewersLeft: [], implementerClosed: true, kept: null },
  worktree: { removed: false, reason: "another call closed it, and answered what became of it" },
};

/** Forgotten first, before any await, so a second close of the same implementer finds nothing, and
 *  remembered again when its cell would not close, so the starter can try again. The worktree goes
 *  only once the cell is gone: its shell stands in it. */
async function closeNow(deps: IssueSessionCloseDeps, entry: IssueSession, isForced: boolean): Promise<CloseResult> {
  const { finished } = entry;
  try {
    const result = await closeAll(deps, entry, isForced);
    // One that is the user's was not closed: what an earlier close left is still so.
    if (result.kept === null || isLeft(result)) await deps.noteClosed(entry, isLeft(result) ? closeSummary(entry, result) : null);
    return result;
  } catch (err) {
    // As it was, so that it can be closed again.
    deps.sessions.set(entry.session, Object.assign(entry, { finished }));
    await deps.noteClosed(entry, `Could not close session ${entry.session}: ${messageOf(err)}. Close its cell.`);
    throw err;
  }
}

/** Why one that is closed because it had ended is not: the user can open it again, and then it is theirs. */
async function whyKept(deps: IssueSessionCloseDeps, session: string): Promise<string | null> {
  if (!(await deps.lookAtSessions())) return "MulmoTerminal cannot tell now whether it runs again. Try again in a moment.";
  if (deps.isEnding(session)) return "it was told to end and has not yet. Try again in a moment.";
  return (await deps.isGone(session)) ? null : "something still runs in it: the user has opened it again, or it never ended. The user closes its cell.";
}

async function closeAll(deps: IssueSessionCloseDeps, entry: IssueSession, isForced: boolean): Promise<CloseResult> {
  const isClosedAsEnded = (entry.finished === "ended" || maybeTheUsers.has(entry)) && !isForced;
  const { finished } = entry;
  deps.sessions.delete(entry.session);
  if (entry.finished === null) entry.finished = "ended";
  // Before its reviewers too: those of a session that is the user's again are the user's.
  const keptWhole = isClosedAsEnded ? await whyKept(deps, entry.session) : null;
  if (keptWhole !== null) {
    deps.sessions.set(entry.session, Object.assign(entry, { finished }));
    return { reviewersClosed: [], reviewersLeft: [], implementerClosed: false, kept: keptWhole, worktree: null };
  }
  const reviewers = await closeReviewers(deps, entry, isForced ? undefined : deps.closeIfOurs);
  const kept = isClosedAsEnded ? await whyKept(deps, entry.session) : null;
  const { isClosed: implementerClosed, wasKilled } = kept === null ? await closeOne(deps, entry.session) : NOT_CLOSED;
  // One that was ended is not followed on, now or after a restart: its merge would end what the user has opened since.
  const endAs = wasKilled && !implementerClosed ? (finished ?? "ended") : finished;
  if (!implementerClosed && endAs !== null) maybeTheUsers.add(entry);
  if (!implementerClosed) deps.sessions.set(entry.session, Object.assign(entry, { finished: endAs }));
  const worktree = implementerClosed ? await worktreeAfterClose(deps, entry) : null;
  return { reviewersClosed: reviewers.closed, reviewersLeft: reviewers.left, implementerClosed, kept, worktree };
}

export function mountIssueSessionCloseRoute(app: Express, deps: IssueSessionCloseDeps): void {
  app.post("/api/plugin/closeIssueSession", async (req, res) => {
    const request = parseCloseRequest(req.body);
    if (!request.ok) return res.json({ message: `closeIssueSession: ${request.error}` });
    const caller = sessionIdFromHeader(req.get(SESSION_HEADER));
    if (!caller) return res.json({ message: "closeIssueSession works only from a MulmoTerminal terminal." });
    const unknown = await deps.takeStock().catch((err: unknown) => messageOf(err));
    if (unknown !== null) return res.json({ message: `Session ${request.session} was not closed: ${unknown}` });
    if (await deps.goesOnIn(request.session))
      return res.json({
        message: `Session ${request.session} was not closed: its work was interrupted, and the queue goes on with it. Wait for its pull request.`,
      });
    const entry = deps.sessions.get(request.session);
    const refusal = closeRefusal(entry, request, caller);
    if (refusal !== null || entry === undefined) return res.json({ message: refusal });
    const result = await closeImplementer(deps, entry, { isForced: request.force });
    return res.json({ message: `${entry.repo}#${entry.issue}: ${closeSummary(entry, result)}` });
  });
}
