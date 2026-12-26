// The reviewer MulmoTerminal starts for a PR (#3425): a worktree of the repository's clone on the
// PR's head, a session of the declared agent there with the round's request as its first message,
// and — for codex — a sandbox that may reach the network, since the reviewer reads and comments on
// its PR with gh. A cell the user opens by hand keeps the user's own sandbox.
import { WorksAlreadyError } from "../session/alone-in-dir.js";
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
  /** Rejects unless it is certain that no agent, or none but `except`, works in the directory. */
  requireNoAgentIn: (dir: string, except?: string) => Promise<void>;
  /** Whether anybody works there, a shell too, or that cannot be told. */
  isInUse: (dir: string) => Promise<boolean>;
}

const NOT_OURS = "its worktree is not one this server made";

async function whyTaken(deps: ReviewWorkspaceDeps, workspace: string): Promise<string | null> {
  try {
    await deps.requireNoAgentIn(workspace);
    return null;
  } catch (err) {
    if (!(err instanceof WorksAlreadyError)) return `${messageOf(err)}. Request the review again in a minute.`;
    return askToClose(err);
  }
}

const askToClose = (err: Error): string =>
  `${err.message}. It may be one of an earlier review that was opened again: ask the user whether its cell can be closed, then request the review again.`;

/** Why the reviewer's worktree may not be moved to another head: the reviewer may have ended while that was fetched, and somebody else
 *  come to work there. Not knowing holds up no round, for the worktree is the reviewer's. */
async function whyNotMoved(deps: ReviewWorkspaceDeps, workspace: string, reviewer: string, isWanted: () => boolean): Promise<string | null> {
  try {
    await deps.requireNoAgentIn(workspace, reviewer);
  } catch (err) {
    if (err instanceof WorksAlreadyError) return askToClose(err);
  }
  return isWanted() ? null : "its review ended meanwhile";
}

export function reviewWorkspaces(deps: ReviewWorkspaceDeps): ReviewWorkspaces {
  // The clone each worktree was made from: `git worktree` is asked from there, and the repository's
  // default clone may have changed since.
  const cloneOfWorkspace = new Map<string, string>();
  // One at a time in each worktree: a removal must not meet the checkout of the next reviewer, nor the other way round.
  const inTurn = createKeySerializer();
  /** Removes the worktree unless somebody works in it, or may. */
  const removeIfEmpty = async (workspace: string): Promise<void> => {
    const clone = cloneOfWorkspace.get(workspace);
    if (clone === undefined) return;
    try {
      await deps.requireNoAgentIn(workspace);
      if (await deps.isInUse(workspace)) throw new Error("something else may be open there");
      const failed = await removeReviewWorktree(deps.worktree, clone, workspace);
      if (failed === null) cloneOfWorkspace.delete(workspace);
      else console.error(`[requestReview] ${failed}`);
    } catch (err) {
      console.error(`[requestReview] could not remove ${workspace}: ${messageOf(err)}`);
    }
  };
  const startIn = async (workspace: string, clone: string, spec: Parameters<ReviewWorkspaces["start"]>[0]): ReturnType<ReviewWorkspaces["start"]> => {
    // The checkout below throws away what is there. One could not be closed, was left by a server before, or is the user's.
    const taken = await whyTaken(deps, workspace);
    if (taken !== null) return taken;
    const placed = await checkoutReviewHead(deps.worktree, clone, workspace, spec.pr, spec.head, () => whyTaken(deps, workspace));
    if (placed !== null) return placed;
    cloneOfWorkspace.set(workspace, clone);
    try {
      const { sessionId } = await deps.spawn(spec.agent, workspace, spec.seed, true, null, {
        ...{ networkAccess: true, neverAsk: true, alone: true },
        onSeedSent: spec.onSeedSent,
      });
      deps.recordSpawn(sessionId, spec.author);
      deps.markVisible(sessionId, spec.agent);
      return { session: sessionId, workspace, clone };
    } catch (err) {
      await removeIfEmpty(workspace);
      return `could not start the reviewer: ${messageOf(err)}`;
    }
  };
  return {
    adopt: ({ workspace, clone }) => {
      if (workspace !== null && clone !== undefined) cloneOfWorkspace.set(workspace, clone);
    },
    start: async (spec) => {
      const clone = await deps.cloneOf(spec.repo);
      if (clone === null) return `no local clone of ${spec.repo} is known to MulmoTerminal`;
      const workspace = reviewWorktreeDir(deps.root(), spec.repo, spec.pr);
      return inTurn(workspace, () => startIn(workspace, clone, spec));
    },
    move: async ({ workspace, pr, reviewer }, head, isWanted) => {
      if (workspace === null) return NOT_OURS;
      return inTurn(workspace, async () => {
        const clone = cloneOfWorkspace.get(workspace);
        return clone === undefined
          ? NOT_OURS
          : checkoutReviewHead(deps.worktree, clone, workspace, pr, head, () => whyNotMoved(deps, workspace, reviewer, isWanted));
      });
    },
    drop: async ({ workspace }) => {
      if (workspace !== null) await inTurn(workspace, () => removeIfEmpty(workspace));
    },
  };
}
