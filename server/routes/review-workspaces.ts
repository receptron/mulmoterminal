// The reviewer MulmoTerminal starts for a PR (#3425): a worktree of the repository's clone on the
// PR's head, a session of the declared agent there with the round's request as its first message,
// and — for codex — a sandbox that may reach the network, since the reviewer reads and comments on
// its PR with gh. A cell the user opens by hand keeps the user's own sandbox.
import { messageOf } from "../errors.js";
import { createKeySerializer } from "../infra/async/serialize-per-key.js";
import { checkoutReviewHead, removeReviewWorktree, reviewWorktreeDir, type ReviewWorktreeDeps } from "../git/review-worktree.js";
import type { SpawnIssueSession } from "../session/spawn/issue-session-spawn.js";
import type { TerminalAgent } from "../../common/sessionAgent.js";
import type { ReviewWorkspaces } from "./review-loop-routes.js";

export interface ReviewWorkspaceDeps {
  cloneOf: (repo: string) => Promise<string | null>;
  /** Where the worktrees go. */
  root: () => string;
  worktree: ReviewWorktreeDeps;
  spawn: SpawnIssueSession;
  recordSpawn: (child: string, parent: string) => void;
  markVisible: (session: string, agent: TerminalAgent) => void;
  isRunning: (session: string) => boolean;
  /** Rejects unless it is certain that no agent works in the directory. */
  requireNoAgentIn: (dir: string) => Promise<void>;
}

const NOT_OURS = "its worktree is not one this server made";

export function reviewWorkspaces(deps: ReviewWorkspaceDeps): ReviewWorkspaces {
  // The clone each worktree was made from: `git worktree` is asked from there, and the repository's
  // default clone may have changed since.
  const cloneOfWorkspace = new Map<string, string>();
  // Who was put in each: a pull request has one worktree, and its next reviewer may come before the last one is closed.
  const putIn = new Map<string, Set<string>>();
  // One at a time in each worktree: a removal must not meet the checkout of the next reviewer, nor the other way round.
  const inTurn = createKeySerializer();
  /** Removes the worktree unless a reviewer that runs is in it. */
  const removeIfEmpty = async (workspace: string): Promise<void> => {
    const clone = cloneOfWorkspace.get(workspace);
    if (clone === undefined || [...(putIn.get(workspace) ?? [])].some(deps.isRunning)) return;
    putIn.delete(workspace);
    try {
      const failed = await removeReviewWorktree(deps.worktree, clone, workspace);
      if (failed === null) cloneOfWorkspace.delete(workspace);
      else console.error(`[requestReview] ${failed}`);
    } catch (err) {
      console.error(`[requestReview] could not remove ${workspace}: ${messageOf(err)}`);
    }
  };
  const startIn = async (workspace: string, clone: string, spec: Parameters<ReviewWorkspaces["start"]>[0]): ReturnType<ReviewWorkspaces["start"]> => {
    // The checkout below throws away what is there. One could not be closed, was left by a server before, or is the user's.
    await deps.requireNoAgentIn(workspace);
    const placed = await checkoutReviewHead(deps.worktree, clone, workspace, spec.pr, spec.head);
    if (placed !== null) return placed;
    cloneOfWorkspace.set(workspace, clone);
    try {
      const { sessionId } = await deps.spawn(spec.agent, workspace, spec.seed, true, null, { networkAccess: true, neverAsk: true, alone: true });
      putIn.set(workspace, new Set(putIn.get(workspace)).add(sessionId));
      deps.recordSpawn(sessionId, spec.author);
      deps.markVisible(sessionId, spec.agent);
      return { session: sessionId, workspace };
    } catch (err) {
      await removeIfEmpty(workspace);
      return `could not start the reviewer: ${messageOf(err)}`;
    }
  };
  return {
    start: async (spec) => {
      const clone = await deps.cloneOf(spec.repo);
      if (clone === null) return `no local clone of ${spec.repo} is known to MulmoTerminal`;
      const workspace = reviewWorktreeDir(deps.root(), spec.repo, spec.pr);
      return inTurn(workspace, () => startIn(workspace, clone, spec));
    },
    move: async ({ workspace, pr }, head) => {
      if (workspace === null) return NOT_OURS;
      return inTurn(workspace, async () => {
        const clone = cloneOfWorkspace.get(workspace);
        return clone === undefined ? NOT_OURS : checkoutReviewHead(deps.worktree, clone, workspace, pr, head);
      });
    },
    drop: async ({ workspace, reviewer }) => {
      if (workspace === null) return;
      await inTurn(workspace, () => {
        putIn.get(workspace)?.delete(reviewer);
        return removeIfEmpty(workspace);
      });
    },
  };
}
