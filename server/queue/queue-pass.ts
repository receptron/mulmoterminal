// One pass of the issue queue (#4308): settles what ended, takes up what runs again, and starts what is next. An
// implementer is followed by the watch over startIssueSession's (issue-session-watch.ts), whoever started it.
import { issueKey, type QueuedIssue } from "../../common/issueQueue.js";
import type { SavedMap } from "../infra/fs/saved-map.js";
import type { IssueFacts } from "../git/issue-facts.js";
import type { BranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import type { IssueSession } from "../routes/issueSessions.js";
import { PR_UNREADABLE } from "../routes/issueSessionWatch.js";
import { ended, followed, forgetOldDone, resumed, startFailed, stopped, waiting, type IssueQueue } from "./queue-rules.js";

export interface QueuePassDeps {
  saved: SavedMap<QueuedIssue>;
  /** The implementers the watch follows. */
  sessions: Map<string, IssueSession>;
  starter: () => IssueStarter;
  /** Null when GitHub did not say. */
  factsOf: (repo: string, issue: number) => Promise<IssueFacts | null>;
  /** Why no implementer could take an issue of this repository to merge, or null. */
  repoRefusal: (repo: string) => Promise<string | null>;
  prOf: (repo: string, branch: string, sinceMs: number) => Promise<BranchPr | null | typeof PR_UNREADABLE>;
  isRunning: (session: string) => boolean;
  /** Its starter may send to it again. */
  recordSpawn: (child: string, parent: string) => void;
  /** The server is going down: nothing more is started. */
  isStopping: () => boolean;
}

type Change = (item: QueuedIssue) => QueuedIssue;

// Only while it is as it was looked at: the user, an agent or startIssueSession may have changed it meanwhile.
const applyTo =
  (seen: QueuedIssue, change: Change) =>
  (items: IssueQueue): QueuedIssue | null => {
    const key = issueKey(seen);
    if (items.get(key) !== seen) return null;
    const next = change(seen);
    items.set(key, next);
    return next;
  };

const record = ({ saved }: QueuePassDeps, seen: QueuedIssue, change: Change): Promise<void> =>
  saved.record((items) => {
    applyTo(seen, change)(items);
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
  const entry = run && deps.sessions.get(run.session);
  if (!run || entry?.finished === null) return;
  // No entry while it still runs: it is being closed.
  if (entry === undefined && deps.isRunning(run.session)) return;
  const pr = run.branch === null ? null : await deps.prOf(item.repo, run.branch, run.startedAtMs);
  if (pr === PR_UNREADABLE) return;
  if (entry?.finished === "ended" && (pr?.state === "MERGED" || pr?.state === "CLOSED")) {
    // The watch had given up on GitHub's answer. It looks once more, tells its starter and closes what is left.
    entry.finished = null;
    return;
  }
  if (pr?.state === "MERGED") return record(deps, item, (seen) => ended(seen, "merged"));
  return record(deps, item, (seen) => ended(seen, pr?.state === "CLOSED" ? "closed" : "ended"));
}

/** The user opened it again after it had ended. */
const isBackAtWork = (deps: QueuePassDeps, { held, run }: QueuedIssue): boolean => held === "session-ended" && run !== null && deps.isRunning(run.session);

async function takeUpAgain(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const running = await deps.saved.change(applyTo(item, resumed));
  if (running !== null) follow(deps, running);
}

async function startOne(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const { repo, issue, agent } = item;
  const [facts, refusal] = await Promise.all([deps.factsOf(repo, issue), deps.repoRefusal(repo)]);
  if (facts === null) return;
  const instead = stopped(item, facts) ?? (refusal === null ? null : startFailed(item, refusal));
  if (instead !== null) return record(deps, item, () => instead);
  if (!deps.isStopping()) await deps.starter().start({ repo, issue, agent }, null, item);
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
  const running = await itemsThat(deps, ({ state }) => state === "running");
  await Promise.all(running.map((item) => settle(deps, item)));
  const back = await itemsThat(deps, (item) => isBackAtWork(deps, item));
  await Promise.all(back.map((item) => takeUpAgain(deps, item)));
  await startWaiting(deps);
  await deps.saved.change(forgetOldDone);
}
