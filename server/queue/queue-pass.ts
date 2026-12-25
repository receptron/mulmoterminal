// One pass of the issue queue (#4308): starts what is next, and looks at what stopped. An implementer is followed to its end by
// the watch over startIssueSession's (issue-session-watch.ts), whoever started it.
import { issueKey, type QueuedIssue } from "../../common/issueQueue.js";
import { mapConcurrent } from "../infra/async/mapConcurrent.js";
import type { SavedMap } from "../infra/fs/saved-map.js";
import { NO_SUCH_ISSUE, type IssueFacts } from "../git/issue-facts.js";
import type { BranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import { followInstead, type IssueSession } from "../routes/issueSessions.js";
import { PR_UNREADABLE } from "../routes/issueSessionWatch.js";
import {
  followed,
  isToGoOn,
  forgetOldDone,
  givenUp,
  isTooOften,
  isPromptOverdue,
  noSuchText,
  notStarted,
  put,
  openedAgain,
  settledMeanwhile,
  standing,
  startFailed,
  stopped,
  takenUp,
  TOO_OFTEN,
  unanswered,
  UNREADABLE_TOO_LONG,
  waiting,
} from "./queue-rules.js";
import type { StoppedLooks } from "./stopped-looks.js";

/** Each is a process of its own that waits for GitHub. */
const LOOKS_AT_ONCE = 4;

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

/** Hands the implementer of a running item to the watch. */
export function follow(deps: Pick<QueuePassDeps, "sessions" | "recordSpawn">, item: QueuedIssue): void {
  const entry = followed(item);
  if (entry === null) return;
  followInstead(deps.sessions, entry);
  if (entry.parent !== null) deps.recordSpawn(entry.session, entry.parent);
}

/** The user may go on with one whose implementer stopped, in a terminal of their own that nobody follows. */
async function lookAtStopped(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const { run } = item;
  if (run === null || deps.isStopping()) return;
  const pr = await deps.prOf(item.repo, run.branch, run.startedAtMs);
  if (pr !== PR_UNREADABLE) await record(deps, item, (seen) => standing(seen, pr?.state ?? null));
}

/** Not while its last implementer is being closed, which would put that one back. */
const followAs =
  (deps: QueuePassDeps, change: Change): Change =>
  (item) => {
    if (deps.closing.has(issueKey(item))) return item;
    const next = change(item);
    follow(deps, next);
    return next;
  };

const UNREADABLE_FOR_MS = 30 * 60_000;
/** Since when GitHub has not said what became of the pull request. */
const unreadableSince = new WeakMap<QueuedIssue, number>();

/** A computer that has just started may not be connected yet. One that GitHub never answers for is the user's. */
function notRead(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const since = unreadableSince.get(item) ?? deps.now();
  if (deps.now() - since >= UNREADABLE_FOR_MS)
    return record(
      deps,
      item,
      followAs(deps, (seen) => givenUp(seen, UNREADABLE_TOO_LONG)),
    );
  return record(deps, item, (seen) => {
    const told = unanswered(seen);
    unreadableSince.set(told, since);
    return told;
  });
}

/** Its pull request may have ended while nobody looked: that is settled without a place, too. */
async function goOnWith(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const { run } = item;
  if (run === null) return;
  const sinceMs = deps.now();
  const pr = await deps.prOf(item.repo, run.branch, run.startedAtMs);
  if (deps.isRunning(run.session)) return record(deps, item, openedAgain);
  if (pr === PR_UNREADABLE) return notRead(deps, item);
  if (pr !== null && pr.state !== "OPEN") return record(deps, item, followAs(deps, settledMeanwhile));
  if (isTooOften(item))
    return record(
      deps,
      item,
      followAs(deps, (seen) => givenUp(seen, TOO_OFTEN)),
    );
  if (deps.isStopping() || !deps.starter().hasPlace()) return;
  const said = await deps.starter().goOn(item, sinceMs);
  if (typeof said === "string" && deps.starter().hasPlace() && !deps.isStopping()) await record(deps, item, (seen) => notStarted(seen, said));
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
