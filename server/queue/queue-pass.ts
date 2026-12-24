// One pass of the issue queue (#4308): settles what ended, takes up what runs again, and starts what is next. An
// implementer is followed by the watch over startIssueSession's (issue-session-watch.ts), whoever started it.
import { issueKey, type QueuedIssue } from "../../common/issueQueue.js";
import type { SavedMap } from "../infra/fs/saved-map.js";
import type { IssueFacts } from "../git/issue-facts.js";
import type { BranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import type { IssueSession } from "../routes/issueSessions.js";
import { PR_UNREADABLE } from "../routes/issueSessionWatch.js";
import { ended, followed, forgetOldDone, stopped, waiting } from "./queue-rules.js";

export interface QueuePassDeps {
  saved: SavedMap<QueuedIssue>;
  /** The implementers the watch follows. */
  sessions: Map<string, IssueSession>;
  starter: () => IssueStarter;
  /** Null when GitHub did not say. */
  factsOf: (repo: string, issue: number) => Promise<IssueFacts | null>;
  prOf: (repo: string, branch: string, sinceMs: number) => Promise<BranchPr | null | typeof PR_UNREADABLE>;
  isRunning: (session: string) => boolean;
  /** Its starter may send to it again. */
  recordSpawn: (child: string, parent: string) => void;
  /** The server is going down: nothing more is started. */
  isStopping: () => boolean;
}

type Change = (item: QueuedIssue) => QueuedIssue;

// Only while it is as it was looked at: the user, an agent or startIssueSession may have changed it meanwhile.
const record = ({ saved }: QueuePassDeps, seen: QueuedIssue, change: Change, holds = (): boolean => true): Promise<void> =>
  saved.record((items) => {
    if (items.get(issueKey(seen)) === seen && holds()) items.set(issueKey(seen), change(seen));
  });

/** Hands the implementer of a running item to the watch. */
export function follow(deps: Pick<QueuePassDeps, "sessions" | "recordSpawn">, item: QueuedIssue): void {
  const entry = followed(item);
  if (entry === null) return;
  deps.sessions.set(entry.session, entry);
  if (entry.parent !== null) deps.recordSpawn(entry.session, entry.parent);
}

/** The watch says at once when a pull request ended. This is for a session that ended, or was closed, without one: the watch
 *  may have given up on a GitHub that did not answer, so it is asked until it does. */
async function settle(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const { run } = item;
  if (run === null) return;
  const entry = deps.sessions.get(run.session);
  // What is saved is settled only by an end that still stands: the watch has the same entry, and nothing runs, neither one
  // that is being closed nor one the user has opened again. Asked once more when GitHub has answered.
  const isStillOver = (): boolean => deps.sessions.get(run.session) === entry && entry?.finished !== null && !deps.isRunning(run.session);
  if (!isStillOver()) return;
  const pr = run.branch === null ? null : await deps.prOf(item.repo, run.branch, run.startedAtMs);
  if (pr === PR_UNREADABLE) return;
  if (entry?.finished === "ended" && (pr?.state === "MERGED" || pr?.state === "CLOSED")) {
    // The watch had given up on GitHub's answer. It looks once more, tells its starter and closes what is left.
    const isCurrent = (await deps.saved.current()).get(issueKey(item)) === item;
    if (isCurrent && isStillOver()) entry.finished = null;
    return;
  }
  if (item.state !== "running") return;
  if (pr?.state === "MERGED") return record(deps, item, (seen) => ended(seen, "merged"), isStillOver);
  return record(deps, item, (seen) => ended(seen, pr?.state === "CLOSED" ? "closed" : "ended"), isStillOver);
}

async function startOne(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const { repo, issue, agent } = item;
  const facts = await deps.factsOf(repo, issue);
  if (facts === null) return;
  const instead = stopped(item, facts);
  if (instead !== null) return record(deps, item, () => instead);
  await deps.starter().start({ repo, issue, agent }, null, item);
}

async function startWaiting(deps: QueuePassDeps): Promise<void> {
  for (const item of waiting(await deps.saved.current())) {
    if (deps.isStopping() || !deps.starter().hasPlace()) return;
    if (!deps.starter().atWorkOn(item)) await startOne(deps, item);
  }
}

const itemsThat = async ({ saved }: QueuePassDeps, holds: (item: QueuedIssue) => boolean): Promise<QueuedIssue[]> =>
  [...(await saved.current()).values()].filter(holds);

export async function passOverQueue(deps: QueuePassDeps): Promise<void> {
  const followedOnes = await itemsThat(deps, ({ state, isClosePending }) => state === "running" || isClosePending);
  await Promise.all(followedOnes.map((item) => settle(deps, item)));
  await startWaiting(deps);
  await deps.saved.change(forgetOldDone);
}
