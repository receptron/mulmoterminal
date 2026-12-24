// An implementer's worktree, removed when closeIssueSession or the watch closes it (#3428) — but only
// when nothing in it is missing from a remote, since its PR may have been closed on unfinished work.
import { existsSync } from "node:fs";
import { repoIdentity } from "../../common/repoEntry.js";
import { git, removeWorktree } from "./worktrees.js";
import { releaseWorktreeEnv } from "../config/worktree/worktree-env.js";
import { worktreeVerdict, type WorktreeFacts, type WorktreeOutcome } from "../routes/issueSessionClose.js";

async function dirtyOf(worktree: string): Promise<boolean | null> {
  const status = await git(["status", "--porcelain"], worktree);
  return status.ok ? status.stdout.trim().length > 0 : null;
}

/** Commits reachable from HEAD that no remote-tracking ref holds: pushed work is on a remote, the rest is not. */
async function unpushedOf(worktree: string): Promise<number | null> {
  const listed = await git(["rev-list", "--count", "HEAD", "--not", "--remotes"], worktree);
  const count = Number(listed.stdout.trim());
  return listed.ok && Number.isInteger(count) ? count : null;
}

export async function worktreeFacts(worktree: string): Promise<WorktreeFacts> {
  if (!existsSync(worktree)) return { exists: false, dirty: false, unpushed: 0 };
  const [dirty, unpushed] = await Promise.all([dirtyOf(worktree), unpushedOf(worktree)]);
  return { exists: true, dirty, unpushed };
}

async function branchOf(worktree: string): Promise<string | null> {
  const head = await git(["symbolic-ref", "--short", "HEAD"], worktree);
  return head.ok ? head.stdout.trim() : null;
}

/** Why it is not the implementer's to remove any more. */
async function takenBack({ worktree, branch, repo }: ImplementerWorktree, { isInUse, repoOf }: WorktreeChecks): Promise<string | null> {
  const found = (await repoOf(worktree))?.repo ?? null;
  if (found === null || repoIdentity(found) !== repoIdentity(repo)) return `it is not known to be a checkout of ${repo} any more`;
  if ((await branchOf(worktree)) !== branch) return "another branch is checked out in it now";
  return (await isInUse(worktree)) ? "a terminal is open in it, or MulmoTerminal cannot tell" : null;
}

export interface WorktreeChecks {
  isInUse: (worktree: string) => Promise<boolean>;
  /** The repository its origin names. */
  repoOf: (dir: string) => Promise<{ repo: string | null } | null>;
}

export interface ImplementerWorktree {
  repo: string;
  worktree: string;
  /** The one it was cut on, removed with it. */
  branch: string;
}

/** The worktree and its local branch, removed as the worktree routes remove one; the remote branch stays. */
export async function removeImplementerWorktree(of: ImplementerWorktree, checks: WorktreeChecks): Promise<WorktreeOutcome> {
  const { worktree } = of;
  const verdict = worktreeVerdict(await worktreeFacts(worktree));
  if (!verdict.remove) return { removed: false, reason: verdict.reason };
  const reason = await takenBack(of, checks);
  if (reason !== null) return { removed: false, reason };
  const result = await removeWorktree(worktree, worktree, { deleteBranch: true });
  if (!result.ok) return { removed: false, reason: `git would not remove it (${result.reason ?? "failed"})` };
  releaseWorktreeEnv(worktree);
  return { removed: true };
}
