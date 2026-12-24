// Whether a directory is still the worktree that a clone has in its list (#4308): git keeps one there whose directory was
// deleted by hand, and another checkout may have come to stand in its place.
import path from "node:path";
import { canonicalPath } from "../infra/fs/canonical-path.js";
import { git } from "./worktrees.js";

/** The git directory that all worktrees of a clone share; null when git does not say. */
async function sharedGitDir(dir: string): Promise<string | null> {
  const asked = await git(["rev-parse", "--git-common-dir"], dir);
  return asked.ok ? canonicalPath(path.resolve(dir, asked.stdout.trim())) : null;
}

/** Rejects unless `worktree` is one of `clone`, with `branch` checked out. */
export async function requireWorktreeOf(clone: string, worktree: string, branch: string | null): Promise<void> {
  const [ofClone, ofWorktree, head] = await Promise.all([sharedGitDir(clone), sharedGitDir(worktree), git(["symbolic-ref", "HEAD"], worktree)]);
  if (ofClone === null || ofClone !== ofWorktree) throw new Error(`${worktree} is not a worktree of ${clone}`);
  // In full: git lengthens the short name of a branch when a tag is called the same.
  if (!head.ok || head.stdout.trim() !== `refs/heads/${branch}`) throw new Error(`${worktree} is not on ${branch ?? "a branch"}`);
}
