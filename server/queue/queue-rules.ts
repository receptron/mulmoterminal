// What may enter the issue queue, and what becomes of an issue in it (#4308). Pure.
import { isQueuedIssue, issueKey, type HeldReason, type IssueRun, type QueuedIssue } from "../../common/issueQueue.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import type { IssueFacts } from "../git/issue-facts.js";
import type { IssueSession, IssueSessionEnd, StartRequest } from "../routes/issueSessions.js";

export type IssueQueue = Map<string, QueuedIssue>;

export const MAX_FAILED_STARTS = 3;
const KEPT_DONE = 50;
const SECOND_MS = 1000;

/** Who asks for an issue: a terminal the user opened, the implementer of an issue, or any other session. */
export type Asker = { kind: "user" } | { kind: "implementer"; of: QueuedIssue } | { kind: "helper" };

const USERS_TERMINAL = "a terminal the user opened as a new one (one that was open before this version, or resumed, does not count)";

export const nameOf = ({ repo, issue }: { repo: string; issue: number }): string => `${repo}#${issue}`;

export function askerOf(items: ReadonlyMap<string, QueuedIssue>, session: string, isUsers: boolean): Asker {
  const of = [...items.values()].find((item) => item.state === "running" && item.run?.session === session);
  if (of) return { kind: "implementer", of };
  return { kind: isUsers ? "user" : "helper" };
}

function factsRefusal(request: StartRequest, facts: IssueFacts | null): string | null {
  if (facts === null) return `GitHub did not say what ${nameOf(request)} is. Try again later.`;
  if (facts.isPullRequest) return `${nameOf(request)} is a pull request, not an issue.`;
  return facts.isOpen ? null : `${nameOf(request)} is closed.`;
}

/** Only what came out of the work goes in without the user: one that was there before is an old issue nobody asked for. */
function askerRefusal(request: StartRequest, asker: Asker, facts: IssueFacts): string | null {
  if (asker.kind === "helper") return `Only ${USERS_TERMINAL}, or an implementer that found the issue in its work, can queue one.`;
  if (asker.kind === "user") return null;
  const { beganAtMs } = asker.of;
  // GitHub says the time to the second.
  if (beganAtMs !== null && facts.createdAtMs >= Math.floor(beganAtMs / SECOND_MS) * SECOND_MS) return null;
  return `${nameOf(request)} is older than your work on ${nameOf(asker.of)}, so it did not come out of it. Tell the user about it instead.`;
}

export const settlingText = (issue: { repo: string; issue: number }): string =>
  `What became of the last implementer of ${nameOf(issue)} is being settled. Try again in a moment.`;

function presentRefusal(existing: QueuedIssue | undefined): string | null {
  if (existing === undefined || existing.state === "done") return null;
  if (existing.state === "held") return `${nameOf(existing)} is in the queue, held for the user: ${heldText(existing)}`;
  return `${nameOf(existing)} is in the queue already (${existing.state}).`;
}

/** The issue whose work it came out of. */
export const originOf = (asker: Asker): string | null => (asker.kind === "implementer" ? nameOf(asker.of) : null);

const entered = ({ repo, issue, agent }: StartRequest, nowMs: number, from: string | null): QueuedIssue => ({
  ...{ repo, issue, agent, title: null, from, queuedAtMs: nowMs, isApproved: false },
  ...{ state: "queued", beganAtMs: null, failedStarts: 0, run: null, held: null, isClosePending: false, detail: null },
});

export type Admission = { ok: true; item: QueuedIssue } | { ok: false; error: string };

export interface Known {
  facts: IssueFacts | null;
  existing: QueuedIssue | undefined;
  nowMs: number;
}

export function admit(request: StartRequest, asker: Asker, { facts, existing, nowMs }: Known): Admission {
  const refused = presentRefusal(existing) ?? factsRefusal(request, facts) ?? (facts && askerRefusal(request, asker, facts));
  if (refused !== null || facts === null) return { ok: false, error: refused ?? "" };
  const item = { ...entered(request, nowMs, originOf(asker)), title: facts.title || null };
  return { ok: true, item: facts.isFromInside ? item : hold(item, "outsider") };
}

/** Why a session that is not the user's may not start an implementer on it directly. The user's may always: they see what they
 *  start. */
export function directRefusal(request: StartRequest, asker: Asker, { facts, existing }: Omit<Known, "nowMs">): string | null {
  if (existing?.state === "held") return `${nameOf(existing)} is held for the user: ${heldText(existing)}`;
  // Nobody is at work on it any more, or this would not be asked: it is about to be held.
  if (existing?.state === "running") return settlingText(existing);
  const refused = factsRefusal(request, facts) ?? (facts && asker.kind === "implementer" ? askerRefusal(request, asker, facts) : null);
  if (refused !== null || facts?.isFromInside || existing?.isApproved) return refused;
  return `${nameOf(request)}: ${HELD_TEXT.outsider}`;
}

/** Why it is not started now though its turn has come, as the item it becomes; null when it may start. Asked again right
 *  before the start: it can have changed since it was put in. */
export function stopped(item: QueuedIssue, facts: IssueFacts): QueuedIssue | null {
  if (!facts.isOpen) return done(item, "it was closed before it was started.");
  if (facts.isPullRequest) return hold(item, "start-failed", "It is a pull request, not an issue.");
  return facts.isFromInside || item.isApproved ? null : hold(item, "outsider");
}

export function dropRefusal(issue: { repo: string; issue: number }, asker: Asker, existing: QueuedIssue | undefined): string | null {
  if (asker.kind !== "user") return `Only ${USERS_TERMINAL} can take an issue out of the queue.`;
  if (existing === undefined) return `${nameOf(issue)} is not in the queue.`;
  const isAtWork = existing.state === "starting" || existing.state === "running";
  return isAtWork ? `${nameOf(existing)} is being worked on. The user can close its cell to stop it.` : null;
}

export const hold = (item: QueuedIssue, held: HeldReason, detail: string | null = null): QueuedIssue => ({ ...item, state: "held", held, detail });

export const done = (item: QueuedIssue, detail: string | null = null): QueuedIssue => ({ ...item, state: "done", held: null, detail });

export function startFailed(item: QueuedIssue, detail: string): QueuedIssue {
  const failed = { ...item, state: "queued" as const, failedStarts: item.failedStarts + 1, detail };
  return failed.failedStarts < MAX_FAILED_STARTS ? failed : hold(failed, "start-failed", detail);
}

/** As it is saved before anything is started on it. One that was done is worked on anew. `from` is the issue whose
 *  implementer starts it. */
export function claimed(request: StartRequest, known: QueuedIssue | undefined, { nowMs, from }: { nowMs: number; from: string | null }): QueuedIssue {
  const item = known === undefined || known.state === "done" ? entered(request, nowMs, from) : known;
  return { ...item, agent: request.agent, state: "starting", run: null, held: null, isClosePending: false, detail: null };
}

/** An implementer was started on it, by the queue or by startIssueSession. */
export function started(
  item: QueuedIssue,
  { session, parent, worktree, branch, startedAtMs }: Omit<IssueRun, "isAssigned">,
  title: string | null,
): QueuedIssue {
  const run = { session, parent, worktree, branch, startedAtMs, isAssigned: item.run?.isAssigned === true };
  return { ...item, title: title ?? item.title, state: "running", beganAtMs: item.beganAtMs ?? startedAtMs, failedStarts: 0, run };
}

const NOT_ASSIGNED = "MulmoTerminal stopped before it was certain that the implementer had its first prompt. Look at its cell.";

/** Followed from now on. One that may sit at an empty prompt is not given it again, since it may have had it: the user looks. */
const takenUp = (item: QueuedIssue): QueuedIssue => (item.run?.isAssigned === false ? { ...item, detail: NOT_ASSIGNED } : item);

/** What it is, now that `isRunning` says which sessions run. One that a server before this one was starting was started when
 *  its session runs, and one whose session had ended is worked on again when the user opened it once more. An end whose
 *  clean-up a server before this one did not finish is taken back: how the pull request stands now decides anew. */
export function takenStock(saved: QueuedIssue, isRunning: (session: string) => boolean, isFirst: boolean): QueuedIssue {
  const item = isFirst && saved.isClosePending ? resumed(saved) : saved;
  const { state, held, run } = item;
  const runs = run !== null && isRunning(run.session);
  if (state === "starting" && isFirst) return runs ? takenUp(started(item, run, null)) : hold(item, "server-stopped");
  if (state === "running" && isFirst && runs) return takenUp(item);
  return held === "session-ended" && runs ? takenUp(resumed(item)) : item;
}

/** The run is the one of that session, and its first prompt has been sent. */
export const assigned = (item: QueuedIssue): QueuedIssue => (item.run === null ? item : { ...item, run: { ...item.run, isAssigned: true } });

/** The user has seen what was to be looked at while it is worked on. */
export const seen = (item: QueuedIssue): QueuedIssue => ({ ...assigned(item), detail: null });

/** What its implementer left was closed, but for what `left` says. */
export const cleanedUp = (item: QueuedIssue, left: string | null): QueuedIssue =>
  left === null && !item.isClosePending ? item : { ...item, isClosePending: false, detail: left ?? item.detail };

const HELD_FOR_END = { closed: "closed-unmerged", ended: "session-ended" } as const;

/** The user said on the page that it is to be worked on after all. */
export const letGo = (item: QueuedIssue): QueuedIssue => ({
  ...item,
  ...{ state: "queued", isApproved: true, failedStarts: 0, run: null, held: null, detail: null },
});

export const ended = (item: QueuedIssue, end: IssueSessionEnd): QueuedIssue => (end === "merged" ? done(item) : hold(item, HELD_FOR_END[end]));

export const resumed = (item: QueuedIssue): QueuedIssue => ({ ...item, state: "running", held: null, isClosePending: false, detail: null });

/** The implementer as the watch follows it, from what was saved of it. */
export const followed = (item: QueuedIssue): IssueSession | null =>
  item.run && {
    ...item.run,
    ...{ repo: item.repo, issue: item.issue, agent: item.agent },
    finished: null,
    blockedTold: false,
    prUnreadable: 0,
  };

export const implementerIn = (items: ReadonlyMap<string, QueuedIssue>, holds: (session: string) => boolean): string | null =>
  [...items.values()].find(({ state, run }) => state !== "done" && run !== null && holds(run.session))?.run?.session ?? null;

const byAge = (a: QueuedIssue, b: QueuedIssue): number => a.queuedAtMs - b.queuedAtMs;

export const waiting = (items: ReadonlyMap<string, QueuedIssue>): QueuedIssue[] => [...items.values()].filter((item) => item.state === "queued").sort(byAge);

/** The issues that are done stay for a while, so that the user sees them. */
export function forgetOldDone(items: IssueQueue): void {
  const finished = [...items.values()].filter((item) => item.state === "done").sort(byAge);
  finished.slice(0, -KEPT_DONE).forEach((item) => items.delete(issueKey(item)));
}

export function restoredQueue(saved: unknown): IssueQueue {
  const items = isUnknownArray(saved) ? saved.filter(isQueuedIssue) : [];
  return new Map(items.map((item) => [issueKey(item), item]));
}

const HELD_TEXT: Record<HeldReason, string> = {
  outsider: "somebody outside the repository wrote it, so the user decides whether it is worked on.",
  "start-failed": "it could not be started.",
  "server-stopped": "MulmoTerminal stopped while it was being started. Look at its worktree first.",
  "closed-unmerged": "its pull request was closed without merging.",
  "session-ended": "its implementer's session ended before the pull request was merged.",
};

function heldText({ held, detail }: QueuedIssue): string {
  const why = held === null ? "" : HELD_TEXT[held];
  return detail === null ? why : `${why} ${detail}`;
}

function whyOf(item: QueuedIssue): string {
  if (item.state === "held") return `: ${heldText(item)}`;
  if (item.detail === null) return "";
  return item.state === "queued" ? `; its last start failed: ${item.detail}` : `: ${item.detail}`;
}

function lineOf(item: QueuedIssue): string {
  const from = item.from === null ? "" : `, found in the work on ${item.from}`;
  const at = item.state === "running" && item.run ? ` in session ${item.run.session}` : "";
  const why = whyOf(item);
  return `- ${nameOf(item)} ${item.state}${at}${from}${why}`;
}

export const inOrder = (items: ReadonlyMap<string, QueuedIssue>): QueuedIssue[] => [...items.values()].sort(byAge);
/** Whether a saved queue can be taken as it is: an issue left out of it would be one that nobody follows. */
export const isSavedQueue = (saved: unknown): boolean => isUnknownArray(saved) && saved.every(isQueuedIssue);

export const listText = (items: ReadonlyMap<string, QueuedIssue>): string =>
  items.size === 0 ? "The issue queue is empty." : inOrder(items).map(lineOf).join("\n");

export function addedText(item: QueuedIssue): string {
  if (item.state === "held") return `${nameOf(item)} is in the queue, held for the user: ${heldText(item)} Tell the user; do not start it yourself.`;
  return `${nameOf(item)} is in the queue. MulmoTerminal starts it when a place is free and follows it to merge.`;
}
