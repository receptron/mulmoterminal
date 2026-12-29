// Pure derivations from a session's activity record: what a flag change makes it, and what
// the row published to subscribers looks like. The decisions only — no publish, no
// persistence, no reap. Split from index.ts (#548 step 3h):
// setWorking and setWaiting differed by one field but each re-derived the same rules, and
// both are load-bearing. The "unchanged" answer is what keeps an idle session from
// republishing on every hook, and the event fallback is what keeps a row labelled with the
// event that last meant something rather than blanking it.
import type { Activity } from "../types.js";
import type { SessionAgent } from "../../../common/sessionAgent.js";
import { ENDED_WHILE_DOWN_EVENT } from "../../../common/endedWhileDown.js";
import { DIALOG_EVENT } from "../../../common/dialogEvent.js";

/** The record to store, or null when nothing changed and the caller should do nothing.
 *  `event` falls back to the previous one so a change that carries no event keeps the
 *  label the row already had; only an explicit null clears it (via a first-ever write). */
export function nextActivity(
  prev: Activity | undefined,
  patch: { working: boolean } | { waiting: boolean },
  event: string | undefined,
  now: number,
): Activity | null {
  const current = prev ?? {};
  const key = "working" in patch ? "working" : "waiting";
  const value = "working" in patch ? patch.working : patch.waiting;
  // A turn this server hears of, by its start or by its end alone: from here on it knows for itself.
  // An exit's reset names no event: a lost tmux client says nothing of the agent.
  const isTurnReport = event !== undefined && event !== ENDED_WHILE_DOWN_EVENT;
  const isHeard = current.presumedIdle === true && key === "working" && isTurnReport;
  if ((current[key] ?? false) === value && !isHeard) return null;
  const next: Activity = { ...current, [key]: value, event: event ?? current.event ?? null, at: now };
  if (isHeard) delete next.presumedIdle;
  return next;
}

/** The record after a Stop reports `count` background tasks still running, or once `unawaited` of them are nothing to wait for and
 *  `count` is the rest. Only a Stop leaves the end of the turn to be told: a failed one's error is on screen, and one
 *  that ended while no server listened may be hours old. Null when that is what it already says. */
export function nextBackgroundActivity(prev: Activity | undefined, count: number, event: string | undefined, now: number, unawaited = 0): Activity | null {
  const current = prev ?? {};
  const resultPending = count > 0 && event === "Stop";
  if ((current.background ?? 0) === count && (current.unawaited ?? 0) === unawaited && (current.resultPending ?? false) === resultPending) return null;
  return { ...current, background: count, unawaited, resultPending, event: event ?? current.event ?? null, at: now };
}

/** Whether tasks of the session's last turn run on, waited for or not: ending the session would end them. */
export const hasTasksRunning = (activity: Pick<Activity, "background" | "unawaited"> | undefined): boolean =>
  (activity?.background ?? 0) + (activity?.unawaited ?? 0) > 0;

/** Whether the session reads as running, as the browser's activityStatus decides it. */
export const readsAsRunning = (activity: Pick<Activity, "working" | "waiting" | "background"> | undefined): boolean =>
  activity?.waiting !== true && (activity?.working === true || (activity?.background ?? 0) > 0);

/** Whether the session is stopped on a question or permission dialog, the state the UI calls blocked. */
export function blockedOnDialog(activity: Activity | undefined): boolean {
  return activity?.waiting === true && activity.event === DIALOG_EVENT;
}

/** The record for a dialog that just opened, or null when the session already reads as blocked.
 *  Unlike nextActivity it writes when `waiting` is ALREADY true under another label: an unread
 *  finished turn leaves the flag set into the next turn, and the label is the only thing that tells
 *  a dialog from that mark. Leaving it would show a session stuck on a dialog as merely "done". */
export function nextDialogActivity(prev: Activity | undefined, now: number): Activity | null {
  const current = prev ?? {};
  if (current.waiting === true && current.event === DIALOG_EVENT) return null;
  return { ...current, waiting: true, event: DIALOG_EVENT, at: now };
}

/** The session row published to subscribers. Every field is defaulted here rather than at
 *  the receiving end, so a session with no activity yet still reads as idle instead of
 *  arriving with holes. */
export interface SessionRow {
  id: string;
  cwd: string | null;
  working: boolean;
  waiting: boolean;
  event: string | null;
  // How many background tasks the last turn left running (#3977).
  background: number;
  // When the activity last changed (server clock), so a grid can order cells by when they reached
  // their state. Null for a session with no activity yet.
  changedAt: number | null;
  lastPrompt: string | null;
  aiTitle: string | null;
  lastResponse: string | null;
  memo: string | null;
  // Started with `notify: false`, so the browser plays no sound for what common/quietNotify.ts drops.
  quiet: boolean;
}

export function sessionRow(
  id: string,
  activity: Activity | undefined,
  cwd: string | null,
  texts: { lastPrompt?: string | undefined; aiTitle?: string | undefined; lastResponse?: string | undefined; memo?: string | undefined },
  quiet = false,
): SessionRow {
  const a = activity ?? {};
  return {
    id,
    cwd,
    quiet,
    working: a.working ?? false,
    waiting: a.waiting ?? false,
    event: a.event ?? null,
    background: a.background ?? 0,
    changedAt: a.at ?? null,
    lastPrompt: texts.lastPrompt ?? null,
    aiTitle: texts.aiTitle ?? null,
    lastResponse: texts.lastResponse ?? null,
    // Null is "this session has no memo", which is exactly what an erase should publish: the
    // receiving header falls back to the AI title on it.
    memo: texts.memo ?? null,
  };
}

/** Whether to re-read the transcript's tail before publishing. `waiting` means a turn just
 *  ended, which is the moment the roster's copy of the reply goes stale; without a cwd
 *  there is no transcript to read. `transcriptCleared` is the third: after a `/clear` our file
 *  holds the ended conversation, so re-reading it is how the pre-clear reply came back (#1085).
 *  And claude only: the read is of CLAUDE's transcript, and codex and cursor end turns with
 *  `waiting` too. Their reply comes from the per-agent read on the session route, which this
 *  value would override (sessionDetailView prefers the live one) if one were ever found (#2124). */
export function shouldRefreshReply(
  activity: Activity | undefined,
  cwd: string | null,
  transcriptCleared: boolean,
  agent: SessionAgent | undefined,
): cwd is string {
  return !!(agent === "claude" && activity?.waiting && cwd && !transcriptCleared);
}
