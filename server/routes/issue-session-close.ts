// Closing a startIssueSession implementer (#3428): its reviewers, its cell, then its worktree. Shared by
// closeIssueSession and the watch, which closes one once its PR is merged or closed. Host tool, before
// the plugin catch-all; the caller is the broker's header, an assertion rather than a credential.
import type { Express } from "express";
import { SESSION_HEADER, sessionIdFromHeader } from "../backends/files/presentPathRoot.js";
import { issueKey } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import type { IssueSession } from "./issueSessions.js";
import { closeRefusal, closeSummary, isLeft, parseCloseRequest, type CloseResult, type WorktreeOutcome } from "./issueSessionClose.js";
import type { ReviewLoop } from "./reviewLoop.js";

export interface IssueSessionCloseDeps {
  sessions: Map<string, IssueSession>;
  loops: Map<string, ReviewLoop>;
  /** End the session and close its cell; false when its tmux session is still there. */
  close: (session: string) => boolean;
  /** It is certain that nothing of the session is left: its worktree may go only then. */
  isGone: (session: string) => Promise<boolean>;
  /** Looks again which sessions run; false when that cannot be told now. */
  lookAtSessions: () => Promise<boolean>;
  isRunning: (session: string) => boolean;
  /** It was closed as `finished` says, or is still at work when that says nothing, but for what `left` says. */
  noteClosed: (entry: IssueSession, left: string | null) => void;
  /** Takes up the implementers of the server before this one, or says why that cannot be done now. */
  takeStock: () => Promise<string | null>;
  /** The issues, by key, whose implementer is being closed: none is started on them meanwhile. */
  closing: Set<string>;
  /** An implementer after this one works, or is about to, in the same worktree. */
  isTakenOver: (entry: IssueSession) => boolean;
  /** Removes a closed reviewer's worktree, as endReview does. Never throws. */
  dropWorkspace: (loop: ReviewLoop) => Promise<void>;
  removeWorktree: (of: Pick<IssueSession, "worktree" | "branch">) => Promise<WorktreeOutcome>;
}

async function closeOne(deps: IssueSessionCloseDeps, session: string): Promise<boolean> {
  try {
    return deps.close(session) && (await deps.isGone(session));
  } catch (err) {
    console.error(`[closeIssueSession] could not close session ${session}: ${messageOf(err)}`);
    return false;
  }
}

/** The review loops the implementer ran, ended, and their reviewers closed with their worktrees. A
 *  loop whose reviewer is still starting names none yet (""); that start ends its reviewer itself
 *  once it sees the loop gone. */
async function closeReviewers(deps: IssueSessionCloseDeps, implementer: string): Promise<{ closed: string[]; left: string[] }> {
  const authored = [...deps.loops].filter(([, loop]) => loop.author === implementer);
  authored.forEach(([key]) => deps.loops.delete(key));
  const started = authored.map(([, loop]) => loop).filter((loop) => loop.reviewer !== "");
  const areClosed = await Promise.all(started.map((loop) => closeOne(deps, loop.reviewer)));
  const closed = started.filter((_, index) => areClosed[index]);
  await Promise.all(closed.map((loop) => deps.dropWorkspace(loop)));
  return { closed: closed.map((loop) => loop.reviewer), left: started.filter((loop) => !closed.includes(loop)).map((loop) => loop.reviewer) };
}

async function worktreeAfterClose(deps: IssueSessionCloseDeps, entry: IssueSession): Promise<WorktreeOutcome> {
  if (deps.isTakenOver(entry)) return { removed: false, reason: "another implementer works in it now" };
  try {
    return await deps.removeWorktree(entry);
  } catch (err) {
    return { removed: false, reason: messageOf(err) };
  }
}

/** Forgotten first, before any await, so a second close of the same implementer finds nothing, and
 *  remembered again when its cell would not close, so the starter can try again. The worktree goes
 *  only once the cell is gone: its shell stands in it. */
export async function closeImplementer(deps: IssueSessionCloseDeps, entry: IssueSession, isForced = false): Promise<CloseResult> {
  const key = issueKey(entry);
  const { finished } = entry;
  deps.closing.add(key);
  try {
    const result = await closeAll(deps, entry, isForced);
    deps.noteClosed(entry, isLeft(result) ? closeSummary(entry, result) : null);
    return result;
  } catch (err) {
    // As it was, so that it can be closed again.
    deps.sessions.set(entry.session, Object.assign(entry, { finished }));
    deps.noteClosed(entry, `Could not close session ${entry.session}: ${messageOf(err)}. Close its cell.`);
    throw err;
  } finally {
    deps.closing.delete(key);
  }
}

/** Why one that is closed because it had ended is not: the user can open it again, and then it is theirs. */
async function whyKept(deps: IssueSessionCloseDeps, session: string): Promise<string | null> {
  if (!(await deps.lookAtSessions())) return "MulmoTerminal cannot tell now whether it runs again. Try again in a moment.";
  return deps.isRunning(session) ? "the user has opened it again. It is their terminal now, and they close its cell." : null;
}

async function closeAll(deps: IssueSessionCloseDeps, entry: IssueSession, isForced: boolean): Promise<CloseResult> {
  const isClosedAsEnded = entry.finished === "ended" && !isForced;
  const { finished } = entry;
  deps.sessions.delete(entry.session);
  if (entry.finished === null) entry.finished = "ended";
  const reviewers = await closeReviewers(deps, entry.session);
  const kept = isClosedAsEnded ? await whyKept(deps, entry.session) : null;
  const implementerClosed = kept === null && (await closeOne(deps, entry.session));
  if (!implementerClosed) deps.sessions.set(entry.session, Object.assign(entry, { finished }));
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
    const entry = deps.sessions.get(request.session);
    const refusal = closeRefusal(entry, request, caller);
    if (refusal !== null || entry === undefined) return res.json({ message: refusal });
    const result = await closeImplementer(deps, entry, request.force);
    return res.json({ message: `${entry.repo}#${entry.issue}: ${closeSummary(entry, result)}` });
  });
}
