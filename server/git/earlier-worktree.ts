// The worktree in which a new implementer goes on with what an earlier one left (#4308).
import { existsSync } from "node:fs";
import type { EarlierWork } from "../../common/issueQueue.js";
import { canonicalPath } from "../infra/fs/canonical-path.js";
import type { StartIssueWorkDeps } from "./issue-work.js";
import { issueWorktree, listWorktrees } from "./worktrees.js";

type FindWorktree = NonNullable<StartIssueWorkDeps["findWorktree"]>;

/** That worktree on that branch and no other, for as long as it exists: the clone in use, the branch or the issue's worktrees may
 *  have changed since, and an implementer elsewhere would start over beside the work. Rejects when it cannot be had. */
export const findEarlierWorktree =
  ({ worktree, branch }: EarlierWork): FindWorktree =>
  async (clone, issue) => {
    if (!existsSync(worktree)) return issueWorktree(clone, issue);
    const found = (await listWorktrees(clone)).find(({ path }) => canonicalPath(path) === canonicalPath(worktree));
    if (found?.branch === branch) return found;
    throw new Error(
      `what was done before is in ${worktree}, on the branch ${branch}, and ${clone} has no such worktree on that branch now. Put it back as it was, or remove that worktree to go on from what was pushed`,
    );
  };
