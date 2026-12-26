// The watch over startIssueSession's implementers (#3413): every few seconds, for each one still at
// work, it looks at the PR from its branch, whether its session still runs, and whether it stopped on
// the user — and types what changed into the session that started it. That session never polls; the
// progress lives here, not in its context (#3403, decision 1).
import { messageOf } from "../errors.js";
import { noticeOf, type IssueSession } from "./issueSessions.js";
import { PR_UNREADABLE, watchMessage, watchStep, type ImplementerEvent, type ImplementerObservation } from "./issueSessionWatch.js";
import { closeAgainText } from "./issueSessionClose.js";
import type { HoldNotice } from "./holdNotice.js";
import type { BranchPr } from "../git/pr-of-branch.js";

export const ISSUE_WATCH_INTERVAL_MS = 30_000;

export interface IssueSessionWatchDeps {
  sessions: Map<string, IssueSession>;
  isRunning: (session: string) => boolean;
  /** Looks again which sessions run; false when that cannot be told now. */
  lookAtSessions: () => Promise<boolean>;
  /** The newest PR from the branch that was not already over at `sinceMs`. */
  prOf: (repo: string, branch: string, sinceMs: number) => Promise<BranchPr | null | typeof PR_UNREADABLE>;
  /** A question dialog is open, or the agent reported it is waiting on a permission prompt. */
  blocked: (session: string) => Promise<boolean>;
  /** Type the line into `parent` once nothing holds its input, unless `ended` says it is gone. */
  deliver: (parent: string, text: string, ended: () => boolean) => Promise<void>;
  /** Tell a starter that its implementer waits for the user, while it does (holdNotice.ts). */
  tellHeld: (notice: HoldNotice) => Promise<void>;
  /** Its session ended before its PR did. False when the next server is to tell of it. */
  noteEnded: (entry: IssueSession) => Promise<boolean>;
  /** Close an implementer whose PR was merged or closed (#3428), answering what it closed and kept. */
  closeFinished: (entry: IssueSession) => Promise<string>;
}

async function observe(deps: IssueSessionWatchDeps, entry: IssueSession): Promise<ImplementerObservation> {
  const ran = deps.isRunning(entry.session);
  const [pr, blocked] = await Promise.all([deps.prOf(entry.repo, entry.branch, entry.startedAtMs), ran ? deps.blocked(entry.session) : Promise.resolve(false)]);
  // The user may have opened it again meanwhile.
  return { running: ran || deps.isRunning(entry.session), pr, blocked };
}

/** A close that failed must not keep the starter from hearing that the PR ended. */
export async function closeFinished(deps: Pick<IssueSessionWatchDeps, "closeFinished">, entry: IssueSession): Promise<string> {
  try {
    return await deps.closeFinished(entry);
  } catch (err) {
    return `Could not close it: ${messageOf(err)}. To close it, ${closeAgainText(entry)}`;
  }
}

/** The newest notice of a hold for each implementer: an earlier one is about a hold that is over. */
const newestHold = new WeakMap<IssueSession, object>();

interface Teller {
  parent: string;
  text: string;
  parentGone: () => boolean;
}

function heldNotice(deps: IssueSessionWatchDeps, entry: IssueSession, { parent, text, parentGone }: Teller): HoldNotice {
  const hold = {};
  newestHold.set(entry, hold);
  const isNewest = (): boolean => newestHold.get(entry) === hold;
  const isGone = (): boolean => !deps.isRunning(entry.session) || deps.sessions.get(entry.session) !== entry || entry.finished !== null;
  const over = (): boolean => parentGone() || isGone() || !entry.blockedTold || !isNewest();
  const answered = (): void => {
    if (isNewest()) entry.blockedTold = false;
  };
  return { to: parent, about: entry.session, text, over, refresh: async () => undefined, isKnown: () => true, answered };
}

/** Tells its starter what it came to; `closed` is what became of its cell and worktree. */
export function tellStarter(deps: IssueSessionWatchDeps, entry: IssueSession, event: ImplementerEvent, closed: string): void {
  const { parent } = entry;
  if (parent === null) return;
  const text = [watchMessage(entry, event), closed].filter(Boolean).join(" ");
  const notice = noticeOf(deps.sessions, entry);
  const parentGone = (): boolean => !deps.isRunning(parent) || notice.isVoid();
  // Not awaited: a dialog holding one starter's input must not hold back the look at the others.
  const telling = event.kind === "blocked" ? deps.tellHeld(heldNotice(deps, entry, { parent, text, parentGone })) : deps.deliver(parent, text, parentGone);
  telling
    .catch((err: unknown) => console.error(`[startIssueSession] could not tell session ${parent} about ${entry.repo}#${entry.issue}: ${messageOf(err)}`))
    .finally(notice.said);
}

/** One look at one implementer: record what it came to, and tell its starter when that is news. */
async function watchOne(deps: IssueSessionWatchDeps, entry: IssueSession): Promise<void> {
  const observed = await observe(deps, entry);
  // closeIssueSession closed it while gh was asked, or ended it for all it could tell: its starter already knows.
  if (deps.sessions.get(entry.session) !== entry || entry.finished !== null) return;
  const step = watchStep(observed, entry);
  entry.blockedTold = step.blockedTold;
  entry.prUnreadable = step.prUnreadable;
  if (step.finished !== null) entry.finished = step.finished;
  if (step.event === null) return;
  const prEnd = step.finished === "merged" || step.finished === "closed" ? step.finished : null;
  // Before the starter is told: a server that stops in between would tell it again.
  if (step.finished === "ended" && !(await deps.noteEnded(entry))) return;
  tellStarter(deps, entry, step.event, prEnd === null ? "" : await closeFinished(deps, entry));
}

/** One pass over every implementer still at work. A starter that is gone is not told, but its
 *  implementers are still followed, so the place each holds is given back when it finishes. */
export async function watchIssueSessions(deps: IssueSessionWatchDeps): Promise<void> {
  const atWork = [...deps.sessions.values()].filter((entry) => entry.finished === null);
  // One that is only not seen to run has not ended.
  if (atWork.length === 0 || !(await deps.lookAtSessions())) return;
  await Promise.all(
    atWork.map((entry) =>
      watchOne(deps, entry).catch((err: unknown) => console.error(`[startIssueSession] could not look at ${entry.repo}#${entry.issue}: ${messageOf(err)}`)),
    ),
  );
}

/** Looks again ISSUE_WATCH_INTERVAL_MS after each pass ends, so a slow gh never runs two passes at once. */
export function startIssueSessionWatch(deps: IssueSessionWatchDeps, intervalMs = ISSUE_WATCH_INTERVAL_MS): void {
  const pass = (): void => {
    void watchIssueSessions(deps).finally(() => setTimeout(pass, intervalMs).unref());
  };
  setTimeout(pass, intervalMs).unref();
}
