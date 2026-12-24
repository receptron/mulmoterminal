// One pass of the issue queue (#4308): settles what ended, follows what a server before this one started, and starts
// what is next.
import { issueKey, type QueuedIssue } from "../../common/issueQueue.js";
import type { SavedMap } from "../infra/fs/saved-map.js";
import type { IssueFacts } from "../git/issue-facts.js";
import type { BranchPr } from "../git/pr-of-branch.js";
import type { IssueStarter } from "../routes/issue-session-routes.js";
import type { IssueSession } from "../routes/issueSessions.js";
import { PR_UNREADABLE } from "../routes/issueSessionWatch.js";
import { done, ended, followed, forgetOldDone, resumed, startFailed, waiting, type IssueQueue } from "./queue-rules.js";

export interface QueuePassDeps {
  saved: SavedMap<QueuedIssue>;
  /** The implementers the watch follows. One of a server before this one is put back into it. */
  sessions: Map<string, IssueSession>;
  starter: () => IssueStarter;
  /** Null when GitHub did not say. */
  factsOf: (repo: string, issue: number) => Promise<IssueFacts | null>;
  prOf: (repo: string, branch: string, sinceMs: number) => Promise<BranchPr | null | typeof PR_UNREADABLE>;
  /** Looks again which sessions run; false when that cannot be told now. */
  lookAtSessions: () => Promise<boolean>;
  isRunning: (session: string) => boolean;
  /** Its starter may send to it again. */
  recordSpawn: (child: string, parent: string) => void;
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

function follow(deps: QueuePassDeps, item: QueuedIssue): void {
  const entry = followed(item);
  if (entry === null) return;
  deps.sessions.set(entry.session, entry);
  if (entry.parent !== null) deps.recordSpawn(entry.session, entry.parent);
}

/** Its session is gone: what its pull request came to says how the work ended. */
async function settleGone(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const { run } = item;
  const pr = !run || run.branch === null ? null : await deps.prOf(item.repo, run.branch, run.startedAtMs);
  if (pr === PR_UNREADABLE) return;
  if (pr?.state === "MERGED") return record(deps, item, (seen) => ended(seen, "merged"));
  return record(deps, item, (seen) => ended(seen, pr?.state === "CLOSED" ? "closed" : "ended"));
}

async function settle(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const session = item.run?.session ?? "";
  const end = deps.sessions.get(session)?.finished;
  if (end === null) return; // the watch is following it
  if (end !== undefined) return record(deps, item, (seen) => ended(seen, end));
  if (deps.isRunning(session)) follow(deps, item);
  else await settleGone(deps, item);
}

/** The user opened it again after it had ended. */
const isBackAtWork = (deps: QueuePassDeps, { held, run }: QueuedIssue): boolean => held === "session-ended" && run !== null && deps.isRunning(run.session);

async function takeUpAgain(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  await record(deps, item, resumed);
  follow(deps, item);
}

async function startOne(deps: QueuePassDeps, item: QueuedIssue): Promise<void> {
  const { repo, issue, agent } = item;
  const facts = await deps.factsOf(repo, issue);
  if (facts === null) return;
  if (!facts.isOpen) return record(deps, item, (seen) => done(seen, "it was closed before it was started."));
  // Saved first, so that a server that stops in the middle of this does not start it twice.
  const claimed = await deps.saved.change(applyTo(item, (seen) => ({ ...seen, state: "starting" })));
  if (claimed === null) return;
  if (!deps.starter().hasPlace()) return record(deps, claimed, () => item);
  const entry = await deps.starter().start({ repo, issue, agent }, null);
  if (typeof entry === "string") await record(deps, claimed, (seen) => startFailed(seen, entry));
}

async function startWaiting(deps: QueuePassDeps): Promise<void> {
  for (const item of waiting(await deps.saved.current())) {
    if (!deps.starter().hasPlace()) return;
    if (!deps.starter().atWorkOn(item)) await startOne(deps, item);
  }
}

export async function passOverQueue(deps: QueuePassDeps): Promise<void> {
  if (!(await deps.lookAtSessions())) return;
  const items = [...(await deps.saved.current()).values()];
  await Promise.all(items.filter((item) => item.state === "running").map((item) => settle(deps, item)));
  await Promise.all(items.filter((item) => isBackAtWork(deps, item)).map((item) => takeUpAgain(deps, item)));
  await startWaiting(deps);
  await deps.saved.change(forgetOldDone);
}
