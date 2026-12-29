// Whether a directory is still the worktree that a clone has in its list (#4308): git keeps one there whose directory was
// deleted by hand, and another checkout may have come to stand in its place.
import path from "node:path";
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { repoIdentity } from "../../common/repoEntry.js";
import { repoForDir } from "./forge-support.js";
import { git } from "./worktrees.js";

/** The git directory that all worktrees of a clone share; null when git does not say. */
export async function sharedGitDir(dir: string): Promise<string | null> {
  const asked = await git(["rev-parse", "--git-common-dir"], dir);
  return asked.ok ? canonicalPath(path.resolve(dir, asked.stdout.trim())) : null;
}

/** In full: git lengthens the short name of a branch when a tag is called the same. */
export async function isOnBranch(worktree: string, branch: string): Promise<boolean> {
  const head = await git(["symbolic-ref", "HEAD"], worktree);
  return head.ok && head.stdout.trim() === `refs/heads/${branch}`;
}

export const isSameRepo = (found: { repo: string | null } | null, repo: string): boolean =>
  typeof found?.repo === "string" && repoIdentity(found.repo) === repoIdentity(repo);

export interface ExpectedWorktree {
  clone: string;
  repo: string;
  branch: string | null;
}

/** Rejects unless `worktree` is one of `clone`, with `branch` checked out. Its origin is asked too, which a worktree may have of
 *  its own. */
export async function requireWorktreeOf({ clone, repo, branch }: ExpectedWorktree, worktree: string): Promise<void> {
  const [ofClone, ofWorktree, origin] = await Promise.all([sharedGitDir(clone), sharedGitDir(worktree), repoForDir(worktree)]);
  if (ofClone === null || ofClone !== ofWorktree) throw new Error(`${worktree} is not a worktree of ${clone}`);
  if (!isSameRepo(origin, repo)) throw new Error(`${worktree} is not a checkout of ${repo}`);
  if (branch === null || !(await isOnBranch(worktree, branch))) throw new Error(`${worktree} is not on ${branch ?? "a branch"}`);
}
