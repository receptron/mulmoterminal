// Closing a startIssueSession implementer (#3428): its reviewers, its cell, then its worktree. Shared by
// closeIssueSession and the watch, which closes one once its PR is merged or closed. Host tool, before
// the plugin catch-all; the caller is the broker's header, an assertion rather than a credential.
import type { Express } from "express";
import { SESSION_HEADER, sessionIdFromHeader } from "../backends/files/presentPathRoot.js";
import { issueKey } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import type { IssueSession } from "./issueSessions.js";
import { closeRefusal, closeSummary, parseCloseRequest, type CloseResult, type WorktreeOutcome } from "./issueSessionClose.js";
import type { ReviewLoop } from "./reviewLoop.js";

export interface IssueSessionCloseDeps {
  sessions: Map<string, IssueSession>;
  loops: Map<string, ReviewLoop>;
  /** End the session and close its cell; false when its tmux session is still there. */
  close: (session: string) => boolean;
  /** It is certain that nothing of the session is left: its worktree may go only then. */
  isGone: (session: string) => Promise<boolean>;
  /** Notices one that ended and that the user has opened again, or says why that cannot be told now. */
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
export async function closeImplementer(deps: IssueSessionCloseDeps, entry: IssueSession): Promise<CloseResult> {
  const key = issueKey(entry);
  deps.closing.add(key);
  return closeAll(deps, entry).finally(() => deps.closing.delete(key));
}

async function closeAll(deps: IssueSessionCloseDeps, entry: IssueSession): Promise<CloseResult> {
  deps.sessions.delete(entry.session);
  if (entry.finished === null) entry.finished = "ended";
  const reviewers = await closeReviewers(deps, entry.session);
  const implementerClosed = await closeOne(deps, entry.session);
  if (!implementerClosed) deps.sessions.set(entry.session, entry);
  const worktree = implementerClosed ? await worktreeAfterClose(deps, entry) : null;
  return { reviewersClosed: reviewers.closed, reviewersLeft: reviewers.left, implementerClosed, worktree };
}

export function mountIssueSessionCloseRoute(app: Express, deps: IssueSessionCloseDeps): void {
  app.post("/api/plugin/closeIssueSession", async (req, res) => {
    const request = parseCloseRequest(req.body);
    if (!request.ok) return res.json({ message: `closeIssueSession: ${request.error}` });
    const caller = sessionIdFromHeader(req.get(SESSION_HEADER));
    if (!caller) return res.json({ message: "closeIssueSession works only from a MulmoTerminal terminal." });
    // One that runs again must not be ended as one that has stopped.
    const unknown = await deps.takeStock().catch((err: unknown) => messageOf(err));
    if (unknown !== null) return res.json({ message: `Session ${request.session} was not closed: ${unknown}` });
    const entry = deps.sessions.get(request.session);
    const refusal = closeRefusal(entry, request, caller);
    if (refusal !== null || entry === undefined) return res.json({ message: refusal });
    const result = await closeImplementer(deps, entry);
    return res.json({ message: `${entry.repo}#${entry.issue}: ${closeSummary(entry, result)}` });
  });
}
