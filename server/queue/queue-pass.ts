// One pass of the issue queue (#4308): starts what is next, and looks at what stopped. An implementer is followed to its end by
// the watch over startIssueSession's (issue-session-watch.ts), whoever started it.
import { issueKey, type QueuedIssue } from "../../common/issueQueue.js";
import { mapConcurrent } from "../infra/async/mapConcurrent.js";
import type { SavedMap } from "../infra/fs/saved-map.js";
import { NO_SUCH_ISSUE, type IssueFacts } from "../git/issue-facts.js";
import type { BranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import { followInstead, type IssueSession, type IssueSessionEnd } from "../routes/issueSessions.js";
import { PR_UNREADABLE, type ImplementerEvent } from "../routes/issueSessionWatch.js";
import {
  answered,
  ended,
  followed,
  isAskedAgain,
  hasTriesLeft,
  whyFailed,
  isToGoOn,
  forgetOldDone,
  givenUp,
  whyNoMore,
  isPromptOverdue,
  noSuchText,
  notStarted,
  put,
  openedAgain,
  standing,
  startFailed,
  stopped,
  takenUp,
  unanswered,
  UNREADABLE_TOO_LONG,
  waiting,
} from "./queue-rules.js";
import type { StoppedLooks } from "./stopped-looks.js";

/** Each is a process of its own that waits for GitHub. */
const LOOKS_AT_ONCE = 4;

/** What becomes of an implementer that ended while no server ran. */
export interface AbsentEnds {
  /** Closes what it left, and nothing that was started in its session since. Says what became of it; never rejects. */
  close: (entry: IssueSession) => Promise<string>;
  /** Tells its starter, when it has one. */
  tell: (entry: IssueSession, event: ImplementerEvent, closed: string) => void;
}

export interface QueuePassDeps {
  saved: SavedMap<QueuedIssue>;
  /** The implementers the watch follows. */
  sessions: Map<string, IssueSession>;
  starter: () => IssueStarter;
  /** Null when GitHub did not say. */
  factsOf: (repo: string, issue: number) => Promise<IssueFacts | null | typeof NO_SUCH_ISSUE>;
  prOf: (repo: string, branch: string, sinceMs: number) => Promise<BranchPr | null | typeof PR_UNREADABLE>;
  isRunning: (session: string) => boolean;
  /** Its starter may send to it again. */
  recordSpawn: (child: string, parent: string) => void;
  /** The issues, by key, whose last implementer is being closed. */
  closing: ReadonlyMap<string, unknown>;
  /** Issues whose end is found and not noted yet. None of them can be taken out meanwhile: its starter would be told twice. */
  settling: Set<string>;
  ends: () => AbsentEnds;
  now: () => number;
  /** The server is going down: nothing more is started. */
  isStopping: () => boolean;
}

type Change = (item: QueuedIssue) => QueuedIssue;

// Only while it is as it was looked at: the user, an agent or startIssueSession may have changed it meanwhile.
const record = ({ saved }: QueuePassDeps, seen: QueuedIssue, change: Change): Promise<void> =>
  saved.record((items) => {
    if (items.get(issueKey(seen)) === seen) put(items, change(seen));
  });

/** Hands the implementer of a running item to the watch, or notes the end of one that is not there. */
export function follow(deps: Pick<QueuePassDeps, "sessions" | "recordSpawn">, item: QueuedIssue, finished: IssueSessionEnd | null = null): IssueSession | null {
  const entry = followed(item, finished);
  if (entry === null) return null;
  // Its starter may still have to be told of the end before: no work went on since.
  if (finished !== null && isAskedAgain(item)) deps.sessions.set(entry.session, entry);
  else followInstead(deps.sessions, entry);
  if (entry.parent !== null) deps.recordSpawn(entry.session, entry.parent);
  return entry;
}

/** The user may go on with one whose implementer stopped, in a terminal of their own that nobody follows. */
async function lookAtStopped(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const { run } = item;
  if (run === null || deps.isStopping()) return;
  const pr = await deps.prOf(item.repo, run.branch, run.startedAtMs);
  if (pr !== PR_UNREADABLE) await record(deps, item, (seen) => standing(seen, pr?.state ?? null));
}

/** Interrupted work that is not gone on with: its starter may wait for nothing else. Of one that the user had go on after it was
 *  held it was told before. */
export function tellStarter(deps: Pick<QueuePassDeps, "ends">, item: QueuedIssue, entry: IssueSession, event: ImplementerEvent, closed = ""): void {
  if (!isAskedAgain(item)) deps.ends().tell(entry, event, closed);
}

/** Does `end` to one that no implementer works on, while it is as it was seen and nothing of it is being closed. */
async function endAbsent<T>(deps: QueuePassDeps, item: QueuedIssue, end: (items: Map<string, QueuedIssue>) => T): Promise<T | null> {
  const made: T[] = [];
  await deps.saved.record((items) => {
    const key = issueKey(item);
    if (items.get(key) === item && !deps.closing.has(key) && !deps.isStopping()) made.push(end(items));
  });
  return made[0] ?? null;
}

/** Its pull request ended while it was interrupted. It is never followed as one at work: that would take a place, and take a session
 *  that the user opens now for the implementer. It stays as it is until that is done, so that a server that stops finds it again. */
async function settle(deps: QueuePassDeps, item: QueuedIssue, end: "merged" | "closed", pr: number): Promise<void> {
  const begun = await endAbsent(deps, item, () => {
    const entry = follow(deps, item, end);
    if (entry !== null) deps.settling.add(issueKey(item));
    return entry && { entry, closed: deps.ends().close(entry) };
  });
  if (begun === null) return;
  const closed = await begun.closed;
  const noted = deps.saved.record((items) => {
    const now = items.get(issueKey(item));
    // What is left of it is noted by the close, but for one that the user has opened again.
    if (now && isToGoOn(now) && now.run?.session === begun.entry.session) put(items, ended(now, end, now === item ? closed : now.detail));
  });
  await noted.finally(() => deps.settling.delete(issueKey(item)));
  tellStarter(deps, item, begun.entry, { kind: end, pr }, closed);
}

async function giveUp(deps: QueuePassDeps, item: QueuedIssue, why: string, pr: Pick<ImplementerEvent & { kind: "ended" }, "pr" | "prUnread">): Promise<void> {
  const entry = await endAbsent(deps, item, (items) => {
    put(items, givenUp(item, why));
    return follow(deps, item, "ended");
  });
  if (entry !== null) tellStarter(deps, item, entry, { kind: "ended", ...pr });
}

/** Nothing follows a session of the user's. */
async function leaveToUser(deps: QueuePassDeps, item: QueuedIssue, pr: BranchPr | null | typeof PR_UNREADABLE): Promise<void> {
  const entry = await endAbsent(deps, item, (items) => {
    put(items, openedAgain(item, pr === PR_UNREADABLE ? null : (pr?.state ?? null)));
    return followed(item, "ended");
  });
  if (entry !== null) tellStarter(deps, item, entry, { kind: "reopened", pr });
}

const UNREADABLE_FOR_MS = 30 * 60_000;
/** Since when GitHub has not said what became of the pull request. */
const unreadableSince = new WeakMap<QueuedIssue, number>();

/** A computer that has just started may not be connected yet. One that GitHub never answers for is the user's. */
function notRead(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const since = unreadableSince.get(item) ?? deps.now();
  if (deps.now() - since >= UNREADABLE_FOR_MS)
    return giveUp(deps, item, hasTriesLeft(item) ? UNREADABLE_TOO_LONG : `${UNREADABLE_TOO_LONG} ${whyFailed(item)}`, { pr: null, prUnread: true });
  return record(deps, item, (seen) => {
    const told = unanswered(seen);
    unreadableSince.set(told, since);
    return told;
  });
}

/** Its pull request may have ended while nobody looked: that is settled without a place, too. */
async function goOnWith(deps: QueuePassDeps, seen: QueuedIssue): Promise<void> {
  const { run } = seen;
  if (run === null) return;
  const sinceMs = deps.now();
  const pr = await deps.prOf(seen.repo, run.branch, run.startedAtMs);
  // The time without an answer is counted anew from then on.
  const item = pr === PR_UNREADABLE ? seen : answered(seen);
  if (item !== seen) await record(deps, seen, () => item);
  if (deps.isRunning(run.session)) return leaveToUser(deps, item, pr);
  if (pr === PR_UNREADABLE) return notRead(deps, item);
  if (pr !== null && pr.state !== "OPEN") return settle(deps, item, pr.state === "MERGED" ? "merged" : "closed", pr.number);
  const why = whyNoMore(item);
  if (why !== null) return giveUp(deps, item, why, { pr: pr?.number ?? null });
  if (deps.isStopping() || !deps.starter().hasPlace()) return;
  const said = await deps.starter().goOn(item, sinceMs);
  if (typeof said === "string") await notGoneOn(deps, item, said, pr?.number ?? null);
}

async function notGoneOn(deps: QueuePassDeps, item: QueuedIssue, said: string, pr: number | null): Promise<void> {
  const now = (await deps.saved.current()).get(issueKey(item));
  if (now === item) {
    // It was refused, not tried.
    if (deps.starter().hasPlace() && !deps.isStopping()) await record(deps, item, (seen) => notStarted(seen, said));
  } else if (now && isToGoOn(now) && !hasTriesLeft(now) && now.run?.session === item.run?.session) await giveUp(deps, now, said, { pr });
}

async function startOne(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const { repo, issue, agent } = item;
  const facts = await deps.factsOf(repo, issue);
  if (facts === null) return record(deps, item, unanswered);
  if (facts === NO_SUCH_ISSUE) return record(deps, item, () => startFailed(item, noSuchText(item)));
  const instead = stopped(item, facts);
  if (instead !== null) return record(deps, item, () => instead);
  const said = await deps.starter().start({ repo, issue, agent }, null, { seen: item, title: facts.title });
  // One that was claimed is not as it was seen any more: what came of that start is noted already.
  if (typeof said === "string" && deps.starter().hasPlace() && !deps.isStopping()) await record(deps, item, (seen) => notStarted(seen, said));
}

async function startWaiting(deps: QueuePassDeps): Promise<void> {
  for (const item of waiting(await deps.saved.current())) {
    if (deps.isStopping()) return;
    if (isToGoOn(item)) await goOnWith(deps, item);
    else if (deps.starter().hasPlace() && !deps.starter().atWorkOn(item)) await startOne(deps, item);
  }
}

export async function passOverQueue(deps: QueuePassDeps, stoppedLooks: StoppedLooks): Promise<void> {
  const overdue = [...(await deps.saved.current()).values()].filter(
    (item) => isPromptOverdue(item, deps.now()) && item.run !== null && deps.isRunning(item.run.session),
  );
  await Promise.all(overdue.map((item) => record(deps, item, takenUp)));
  await startWaiting(deps);
  // After the starts, which do not wait for it.
  await mapConcurrent(stoppedLooks(await deps.saved.current()), LOOKS_AT_ONCE, (item) => lookAtStopped(deps, item));
  // Last, for it writes what could not be saved before too.
  await deps.saved.record(forgetOldDone);
}
