// What may enter the issue queue, and what becomes of an issue in it (#4308). Pure.
import { PROMPT_DUE_MS } from "../session/spawn/prompt-due.js";
import {
  isQueuedIssue,
  issueKey,
  MAX_FAILED_STARTS,
  isPromptUnsure,
  PROMPT_UNSURE,
  withoutPromptUnsure,
  type HeldReason,
  type IssueRun,
  type QueuedIssue,
} from "../../common/issueQueue.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { NO_SUCH_ISSUE, type IssueFacts } from "../git/issue-facts.js";
import type { PrState } from "../routes/issueSessionWatch.js";
import type { IssueSession, IssueSessionEnd, StartRequest } from "../routes/issueSessions.js";

export type IssueQueue = Map<string, QueuedIssue>;

const KEPT_DONE = 50;
const SECOND_MS = 1000;

/** Who asks for an issue: a terminal the user opened, the implementer of an issue, or any other session. */
export type Asker = { kind: "user" } | { kind: "implementer"; of: QueuedIssue } | { kind: "helper" };

const USERS_TERMINAL = "a terminal the user opened as a new one (one that was open before this version, or resumed, does not count)";

export const nameOf = ({ repo, issue }: { repo: string; issue: number }): string => `${repo}#${issue}`;

// A server that stops in the middle of a start leaves it as starting, though its agent may be at work.
/** Its implementer was interrupted, and goes on when its turn comes. */
export const isToGoOn = ({ state, run }: QueuedIssue): boolean => state === "queued" && run !== null;

const isAtWork = ({ state }: QueuedIssue): boolean => state === "starting" || state === "running";

/** `work` is what the session was at work on when it asked, which may have ended since. */
export function askerOf(
  items: ReadonlyMap<string, QueuedIssue>,
  session: string,
  { isUsers = false, work }: { isUsers?: boolean; work?: QueuedIssue | undefined } = {},
): Asker {
  const of = work ?? [...items.values()].find((item) => (isAtWork(item) || isToGoOn(item)) && item.run?.session === session);
  if (of) return { kind: "implementer", of };
  return { kind: isUsers ? "user" : "helper" };
}

type Looked = IssueFacts | null | typeof NO_SUCH_ISSUE;
const factsIn = (looked: Looked): IssueFacts | null => (looked === NO_SUCH_ISSUE ? null : looked);

export const noSuchText = (issue: { repo: string; issue: number }): string =>
  `GitHub shows no ${nameOf(issue)} to the login of gh here: it was deleted, or that login may not see it.`;

function factsRefusal(request: StartRequest, facts: Looked): string | null {
  if (facts === NO_SUCH_ISSUE || facts?.isRenumbered) return noSuchText(request);
  if (facts === null) return `GitHub did not say what ${nameOf(request)} is. Try again later.`;
  if (facts.isPullRequest) return `${nameOf(request)} is a pull request, not an issue.`;
  return facts.isOpen ? null : `${nameOf(request)} is closed.`;
}

/** Only what came out of the work goes in without the user: one that was there before is an old issue nobody asked for. */
function askerRefusal(request: StartRequest, asker: Asker, facts: IssueFacts): string | null {
  if (asker.kind === "helper") return `Only ${USERS_TERMINAL}, or an implementer that found the issue in its work, can queue one.`;
  if (asker.kind === "user") return null;
  const beganAtMs = asker.of.beganAtMs ?? asker.of.run?.startedAtMs ?? null;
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
  ...{ state: "queued", beganAtMs: null, failedStarts: 0, run: null, held: null, detail: null },
});

export type Admission = { ok: true; item: QueuedIssue } | { ok: false; error: string };

export interface Known {
  facts: Looked;
  existing: QueuedIssue | undefined;
  nowMs: number;
}

export function admit(request: StartRequest, asker: Asker, { facts: looked, existing, nowMs }: Known): Admission {
  const facts = factsIn(looked);
  const refused = presentRefusal(existing) ?? factsRefusal(request, looked) ?? (facts && askerRefusal(request, asker, facts));
  if (refused !== null || facts === null) return { ok: false, error: refused ?? "" };
  const item = { ...entered(request, nowMs, originOf(asker)), title: facts.title || null };
  return { ok: true, item: facts.isFromInside ? item : hold(item, "outsider") };
}

/** Why a session that is not the user's may not start an implementer on it directly. The user's may always: they see what they
 *  start. */
export function directRefusal(request: StartRequest, asker: Asker, { facts: looked, existing }: Omit<Known, "nowMs">): string | null {
  const facts = factsIn(looked);
  if (existing?.state === "held") return `${nameOf(existing)} is held for the user: ${heldText(existing)}`;
  // Its implementer has stopped or is being closed, or this would not be asked.
  if (existing?.state === "running") return settlingText(existing);
  const refused = factsRefusal(request, looked) ?? (facts && asker.kind === "implementer" ? askerRefusal(request, asker, facts) : null);
  if (refused !== null) return refused;
  // An approval is for the queue alone, which asks where the issue is and what it is called right before it starts it.
  if (existing?.state === "queued" && existing.isApproved) return `${nameOf(existing)} was approved by the user: the queue starts it once a place is free.`;
  if (facts?.isFromInside) return null;
  return `${nameOf(request)}: ${HELD_TEXT.outsider}`;
}

/** The user let it start, and it is still what they read then. */
const isAsApproved = (item: QueuedIssue, facts: IssueFacts): boolean => item.isApproved && facts.title === (item.title ?? "");

const retitled = (item: QueuedIssue, title: string): QueuedIssue =>
  hold({ ...item, title: title || null, isApproved: false }, "outsider", "Its title was changed after the user let it start.");

/** GitHub answers for an issue that was moved as it is where it went: the user let another one start. */
const moved = (item: QueuedIssue, movedTo: string): QueuedIssue => hold({ ...item, isApproved: false }, "moved", `It is in ${movedTo} now.`);

/** Why it is not started now though its turn has come, as the item it becomes; null when it may start. Asked again when
 *  its turn has come: it can have changed since it was put in. */
export function stopped(item: QueuedIssue, facts: IssueFacts): QueuedIssue | null {
  if (!facts.isOpen) return done(item, "it was closed before it was started.");
  if (facts.isPullRequest) return hold(item, "start-failed", "It is a pull request, not an issue.");
  // Before who wrote it: that is answered for the repository it is in now.
  if ((item.isApproved || facts.isRenumbered) && facts.movedTo !== null) return moved(item, facts.movedTo);
  if (facts.isFromInside) return null;
  if (isAsApproved(item, facts)) return null;
  return item.isApproved ? retitled(item, facts.title) : hold({ ...item, title: facts.title || null }, "outsider");
}

export function dropRefusal(issue: { repo: string; issue: number }, asker: Asker, existing: QueuedIssue | undefined): string | null {
  if (asker.kind !== "user") return `Only ${USERS_TERMINAL} can take an issue out of the queue.`;
  if (existing === undefined) return `${nameOf(issue)} is not in the queue.`;
  return isAtWork(existing) ? `${nameOf(existing)} is being worked on. The user can close its cell to stop it.` : null;
}

export const hold = (item: QueuedIssue, held: HeldReason, detail: string | null = null): QueuedIssue => ({ ...item, state: "held", held, detail });

/** The user's approval was for this work alone: the issue may be opened again. */
export const done = (item: QueuedIssue, detail: string | null = null): QueuedIssue => ({
  ...item,
  state: "done",
  isApproved: false,
  held: null,
  detail,
});

export const hasTriesLeft = ({ failedStarts }: QueuedIssue): boolean => failedStarts < MAX_FAILED_STARTS;

export function startFailed(item: QueuedIssue, detail: string): QueuedIssue {
  const failed = { ...item, state: "queued" as const, failedStarts: item.failedStarts + 1, detail };
  // One to go on with is given up by the pass, which tells its starter.
  return hasTriesLeft(failed) || item.run !== null ? failed : hold(failed, "start-failed", detail);
}

const UNANSWERED = "GitHub did not say what it is by now, so it is not started yet. It is asked again.";

/** Its turn has come, and it was not even claimed. */
export const notStarted = (item: QueuedIssue, why: string): QueuedIssue => (item.detail === why ? item : { ...item, detail: why });

/** Its turn has come and nobody can say what it is. Why its last try failed is still to be told. The same item when that is told already. */
export const unanswered = (item: QueuedIssue): QueuedIssue => (item.detail === UNANSWERED || !hasTriesLeft(item) ? item : { ...item, detail: UNANSWERED });

/** GitHub said it after all. The same item when nothing was told of that. */
export const answered = (item: QueuedIssue): QueuedIssue => (item.detail === UNANSWERED ? { ...item, detail: null } : item);

/** As it is saved before anything is started on it. One that was done is worked on anew. `from` is the issue whose
 *  implementer starts it. */
export function claimed(
  request: StartRequest,
  known: QueuedIssue | undefined,
  { nowMs, from, isByQueue }: { nowMs: number; from: string | null; isByQueue: boolean },
): QueuedIssue {
  const item = known === undefined || known.state === "done" ? entered(request, nowMs, from) : known;
  return { ...item, agent: request.agent, state: "starting", failedStarts: isByQueue ? item.failedStarts : 0, run: null, held: null, detail: null, isByQueue };
}

/** An implementer was started on it, by the queue or by startIssueSession. */
export function started(item: QueuedIssue, { session, parent, worktree, branch, startedAtMs }: Omit<IssueRun, "isAssigned">): QueuedIssue {
  const { timesGoneOn } = item.run ?? {};
  const run = { session, parent, worktree, branch, startedAtMs, isAssigned: item.run?.isAssigned === true, ...(timesGoneOn !== undefined && { timesGoneOn }) };
  return { ...item, state: "running", beganAtMs: item.beganAtMs ?? startedAtMs, failedStarts: 0, run };
}

/** One that may sit at an empty prompt is not given it again, since it may have had it: the user looks. */
export const takenUp = (item: QueuedIssue): QueuedIssue =>
  item.run?.isAssigned === false && !isPromptUnsure(item) ? { ...item, detail: [item.detail, PROMPT_UNSURE].filter(Boolean).join(" ") } : item;

/** What a server finds an issue to be that an earlier one saved. One it was starting was started when its session runs. */
export function restored(item: QueuedIssue, isRunning: (session: string) => boolean): QueuedIssue {
  const { state, run } = item;
  const runs = run !== null && isRunning(run.session);
  if (state === "starting" && runs) return takenUp(started(item, run));
  if (state !== "starting" && state !== "running") return item;
  return runs ? takenUp(item) : cutOff(item);
}

/** An agent that takes the computer down would do so for ever. */
export const MAX_TIMES_GONE_ON = 3;

/** Back into the queue: its implementer went down with the server. The run is saved before any agent is started, so without one nobody
 *  has begun. A start that a session had asked for is not made again then: nothing says any more who is to be told of it. */
function cutOff(item: QueuedIssue): QueuedIssue {
  const { run } = item;
  const back: QueuedIssue = { ...item, state: "queued", failedStarts: Math.min(item.failedStarts, MAX_FAILED_STARTS - 1), held: null };
  if (run !== null) return { ...back, beganAtMs: item.beganAtMs ?? run.startedAtMs, detail: withoutPromptUnsure(item) };
  return item.isByQueue === true ? { ...back, beganAtMs: null, detail: null } : hold(item, "server-stopped");
}

/** The run it goes on with. `sinceMs` is from before its pull request was looked at, so that no end of that falls in between:
 *  GitHub says the time of one to the second. */
export const nextRun = (run: IssueRun, sinceMs: number): IssueRun => ({
  ...run,
  ...{ startedAtMs: Math.floor(sinceMs / SECOND_MS) * SECOND_MS, isAssigned: false, timesGoneOn: (run.timesGoneOn ?? 0) + 1 },
});

const TOO_OFTEN = `It was interrupted again after it had been gone on with ${MAX_TIMES_GONE_ON} times.`;
const FAILED_TOO_OFTEN = `Going on with it failed ${MAX_FAILED_STARTS} times.`;
export const whyFailed = ({ detail }: QueuedIssue): string => detail ?? FAILED_TOO_OFTEN;
export const UNREADABLE_TOO_LONG = "GitHub did not say for a long time what became of its pull request, so it was not gone on with.";
/** It is not gone on with by itself. */
export const givenUp = (item: QueuedIssue, why: string): QueuedIssue => hold(item, "session-ended", why);
const isTooOften = ({ run }: QueuedIssue): boolean => (run?.timesGoneOn ?? 0) >= MAX_TIMES_GONE_ON;
/** Why it is not to be gone on with by itself any more. Its last try may have failed right before the server stopped. */
export function whyNoMore(item: QueuedIssue): string | null {
  if (isTooOften(item)) return TOO_OFTEN;
  return hasTriesLeft(item) ? null : whyFailed(item);
}

/** The user had it go on after it was held, and it has not yet. */
export const isAskedAgain = ({ run }: QueuedIssue): boolean => run?.timesGoneOn === 0;

const LEFT_OPEN = "Its session was opened again before MulmoTerminal went on with it, so it is left to you.";
/** Ends what is said of one that can be gone on with. It goes once that is over. */
export const CLOSE_CELL_FIRST = " To have it gone on with, close that cell first.";

/** The user, or a page by itself, opened its session again before its turn came: it is theirs, as one opened while it is held. */
export const openedAgain = (item: QueuedIssue, pr: PrState | null): QueuedIssue => standing(hold(item, "session-ended", LEFT_OPEN + CLOSE_CELL_FIRST), pr);

/** The run is the one of that session, and its first prompt has been sent. */
export const assigned = (item: QueuedIssue): QueuedIssue =>
  item.run === null ? item : { ...item, detail: withoutPromptUnsure(item), run: { ...item.run, isAssigned: true } };

/** Its terminal here may have gone before the prompt was typed: the agent waits, and the user is told while the server runs too. */
export const isPromptOverdue = (item: QueuedIssue, nowMs: number): boolean =>
  item.state === "running" && !isPromptUnsure(item) && item.run?.isAssigned === false && nowMs - item.run.startedAtMs >= PROMPT_DUE_MS;

/** The user has seen what was to be looked at while it is worked on: its prompt only when that was asked about. */
export const seen = (item: QueuedIssue): QueuedIssue => ({ ...(isPromptUnsure(item) ? assigned(item) : item), detail: null });

/** The user said on the page that it is to be worked on after all. */
export function letGo(item: QueuedIssue): QueuedIssue {
  const { run } = item;
  const back: QueuedIssue = { ...item, state: "queued", failedStarts: 0, held: null, detail: null };
  if (run === null) return { ...back, isApproved: true };
  return { ...back, beganAtMs: item.beganAtMs ?? run.startedAtMs, run: { ...run, timesGoneOn: 0 } };
}

const HELD_FOR_END = { closed: "closed-unmerged", ended: "session-ended" } as const;

/** Nobody is at work on it any more, so there is no prompt left to see to. */
export const ended = (item: QueuedIssue, end: IssueSessionEnd, detail: string | null): QueuedIssue =>
  end === "merged" ? done(item, withoutPromptUnsure({ detail })) : hold(item, HELD_FOR_END[end], withoutPromptUnsure({ detail }));

/** Its implementer was closed after that `end`, but for what `left` says; null when it could not be, and is still at work. */
export function closed(item: QueuedIssue, end: IssueSessionEnd | null, left: string | null): QueuedIssue {
  const noted = { ...item, detail: left };
  if (end === null || item.state !== "running") return isPromptUnsure(item) ? takenUp(noted) : noted;
  return ended(item, end, left);
}

/** What became of the pull request of one that nobody follows any more, since its implementer had stopped. */
export function standing(item: QueuedIssue, pr: PrState | null): QueuedIssue {
  const detail = item.detail?.replace(CLOSE_CELL_FIRST, "") ?? null;
  if (pr === "MERGED" && detail === LEFT_OPEN) return done(item, detail);
  if (pr === "MERGED")
    return done(
      item,
      detail === null
        ? `It was merged after its implementer had stopped, so nothing was closed. See whether ${item.run?.worktree ?? ""} is still there.`
        : `It was merged after its implementer had stopped. What was left before: ${detail}`,
    );
  return pr === "CLOSED" && item.held !== "closed-unmerged" ? hold(item, "closed-unmerged", detail) : item;
}

/** The implementer as the watch follows it, from what was saved of it; one whose end is known is not looked at any more. */
export const followed = (item: QueuedIssue, finished: IssueSessionEnd | null = null): IssueSession | null =>
  item.run && {
    ...item.run,
    ...{ repo: item.repo, issue: item.issue, agent: item.agent },
    finished,
    blockedTold: false,
    prUnreadable: 0,
  };

const byAge = (a: QueuedIssue, b: QueuedIssue): number => a.queuedAtMs - b.queuedAtMs;

export const waiting = (items: ReadonlyMap<string, QueuedIssue>): QueuedIssue[] => [...items.values()].filter((item) => item.state === "queued").sort(byAge);

/** The issues are kept, and saved, in this order: one that is done now goes last. */
export function put(items: IssueQueue, item: QueuedIssue): void {
  const key = issueKey(item);
  if (item.state === "done" && items.get(key)?.state !== "done") items.delete(key);
  items.set(key, item);
}

/** Those that were done last stay for a while, so that the user sees them. */
export function forgetOldDone(items: IssueQueue): void {
  const finished = [...items.values()].filter((item) => item.state === "done");
  finished.slice(0, -KEPT_DONE).forEach((item) => items.delete(issueKey(item)));
}

export function restoredQueue(saved: unknown): IssueQueue {
  const items = isUnknownArray(saved) ? saved.filter(isQueuedIssue) : [];
  return new Map(items.map((item) => [issueKey(item), item]));
}

const HELD_TEXT: Record<HeldReason, string> = {
  outsider: "somebody outside the repository wrote it, so the user decides whether it is worked on.",
  "start-failed": "it could not be started.",
  moved: "it was moved to another repository, or its repository was renamed. To have it worked on, take it out and put it in the queue from there.",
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
  return item.state === "queued" && item.detail !== UNANSWERED ? `; its last start failed: ${item.detail}` : `: ${item.detail}`;
}

function lineOf(item: QueuedIssue): string {
  const from = item.from === null ? "" : `, found in the work on ${item.from}`;
  const at = item.state === "running" && item.run ? ` in session ${item.run.session}` : "";
  const why = whyOf(item);
  return `- ${nameOf(item)} ${item.state}${at}${from}${why}`;
}

/** The oldest first, and then those that are done, the last one last. */
export const inOrder = (items: ReadonlyMap<string, QueuedIssue>): QueuedIssue[] => {
  const all = [...items.values()];
  return [...all.filter(({ state }) => state !== "done").sort(byAge), ...all.filter(({ state }) => state === "done")];
};

const isEachOnce = (names: readonly string[]): boolean => new Set(names).size === names.length;

/** Whether a saved queue can be taken as it is: an issue left out of it would be one that nobody follows, and so would one of two
 *  under one name or with one session. */
export function isSavedQueue(saved: unknown): boolean {
  if (!isUnknownArray(saved)) return false;
  const items = saved.filter(isQueuedIssue);
  const sessions = items.flatMap(({ run }) => (run === null ? [] : [run.session]));
  return items.length === saved.length && isEachOnce(items.map(issueKey)) && isEachOnce(sessions);
}

export const listText = (items: ReadonlyMap<string, QueuedIssue>): string =>
  items.size === 0 ? "The issue queue is empty." : inOrder(items).map(lineOf).join("\n");

export function addedText(item: QueuedIssue): string {
  if (item.state === "held") return `${nameOf(item)} is in the queue, held for the user: ${heldText(item)} Tell the user; do not start it yourself.`;
  return `${nameOf(item)} is in the queue. MulmoTerminal starts it when a place is free and follows it to merge.`;
}
