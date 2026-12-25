// startIssueSession, closeIssueSession, the issue queue and the watch over their implementers, on this server.
import { randomUUID } from "node:crypto";
import type { Express } from "express";
import { forgeFromRepoEntry } from "../git/forge-host.js";
import { removeImplementerWorktree } from "../git/implementer-worktree.js";
import { isWorktreeInUse } from "../git/worktree-cleanup.js";
import { startIssueWork, type StartIssueWorkDeps } from "../git/issue-work.js";
import { fetchBranchPr } from "../git/pr-of-branch.js";
import { repoForDir } from "../git/forge-support.js";
import { requireWorktreeOf } from "../git/worktree-identity.js";
import { worktreeGitRoots } from "../git/worktree-git-dirs.js";
import { issueQueueOnHost, startIssueQueue } from "../queue/issue-queue-on-host.js";
import { CLOSE_CELL_FIRST } from "../queue/queue-rules.js";
import { isSameRealPath } from "../infra/fs/canonical-path.js";
import type { IssueQueueOnHost } from "../queue/issue-queue.js";
import type { AbsentEnds } from "../queue/queue-pass.js";
import type { ReviewSettings } from "../../common/reviewSettings.js";
import { deliverWhenFree, inputHeld, until } from "./deliverWhenFree.js";
import { tellOfHold, type HoldNoticeDeps } from "./holdNotice.js";
import { mountIssueQueueTool } from "./issue-queue-routes.js";
import { closeImplementer, endReviewsOf, mountIssueSessionCloseRoute, type CloseHow, type IssueSessionCloseDeps } from "./issue-session-close.js";
import { implementerSpawn, mountIssueSessionRoutes, type IssueSessionRouteDeps } from "./issue-session-routes.js";
import { closeFinished, startIssueSessionWatch, tellStarter, type IssueSessionWatchDeps } from "./issue-session-watch.js";
import { keepIssueWork } from "./issue-work-kept.js";
import { closeSummary } from "./issueSessionClose.js";
import type { IssueSession } from "./issueSessions.js";
import { getMaxIssueSessions } from "../config/config-routes.js";
import { markUnplacedSession, placedSessionsHydrated, ptys, unmarkPlaced } from "../session/registry.js";
import { showQuietly } from "../session/unplaced-announce.js";
import { spawnedSessions } from "../session/spawned-sessions.js";
import { isEnding } from "../session/pty/ending-ptys.js";
import { heldSessions, isAtWorkOnHost, isGoneOnHost } from "../session/agents-at-work.js";
import { certainOccupancy, claimLaunch, requireNoAgentIn } from "../session/credentials/worktree-session-limit.js";
import type { SpawnIssueSession } from "../session/spawn/issue-session-spawn.js";

export interface IssueSessionsHost {
  spawnIssueSession: SpawnIssueSession;
  ask: HoldNoticeDeps;
  review: Pick<IssueSessionCloseDeps, "loops" | "close" | "closeIfOurs" | "closeIfAlone" | "dropWorkspace">;
  cloneOf: (repo: string) => Promise<string | null>;
  /** The review settings a repository's clone declares, or why there are none. */
  reviewSettingsIn: (repo: string, dir: string) => ReviewSettings | string;
  /** The reviews of the server before are not taken up yet. They go by which implementers have ended, so none is started or closed. */
  areReviewsSettling: () => boolean;
}

export interface SavedIssueWork {
  queue: IssueQueueOnHost;
  /** Starts it on what is saved: not before the server has its address, which names the file, for until then another server
   *  may be at work on it. */
  start: () => void;
}

const isGitHub = (repo: string): boolean => forgeFromRepoEntry(repo)?.kind === "github";

/** Why the issue queue takes no issue of this repository: its implementer would have nowhere to work, or stop at its review. */
async function queueRefusal(repo: string, { cloneOf, reviewSettingsIn }: IssueSessionsHost): Promise<string | null> {
  if (!isGitHub(repo)) return `${repo} is not a GitHub repository; the implementer's skill reads issues and pull requests with gh.`;
  const dir = await cloneOf(repo);
  if (dir === null) return `${repo} has no clone configured here, so there is nowhere to cut a worktree.`;
  return reviewRefusal(reviewSettingsIn(repo, dir));
}

const reviewRefusal = (settings: ReviewSettings | string): string | null => (typeof settings === "string" ? settings : null);

/** Asked right before the spawn, while the launch holds its claim on the worktree: a new one could have been entered too. */
const whereNobodyWorks =
  (repo: string, clone: string, spawnSeeded: StartIssueWorkDeps["spawnSeeded"]): StartIssueWorkDeps["spawnSeeded"] =>
  async (worktree, seed, branch, title) => {
    await requireWorktreeOf({ clone, repo, branch }, worktree);
    await requireNoAgentIn(worktree);
    return spawnSeeded(worktree, seed, branch, title);
  };

const markVisible: IssueSessionRouteDeps["markVisible"] = (session, agent, isAsked) => {
  const cwd = ptys.get(session)?.cwd;
  if (isAsked) markUnplacedSession(session, agent, true, cwd);
  else showQuietly(session, agent, cwd);
};

/** Only once nothing of the session is left: a shell beside its agent would be given the prompt instead of a new agent. */
const goOnOnHost =
  ({ spawnIssueSession }: Pick<IssueSessionsHost, "spawnIssueSession">, endReviews: (session: string) => Promise<void>): IssueSessionRouteDeps["goOn"] =>
  async ({ repo, agent, run, clone }, seed, onSeedSent, typeSeedUntilMs) => {
    const { session, worktree, branch } = run;
    const claim = claimLaunch(worktree);
    try {
      if (claim.contended) throw new Error(`something is being started in ${worktree}`);
      if (!(await isGoneOnHost(session)))
        throw new Error(`something of session ${session} may still be there, such as a shell in its cell.${CLOSE_CELL_FIRST}`);
      await requireWorktreeOf({ clone, repo, branch }, worktree);
      await requireNoAgentIn(worktree);
      await endReviews(session);
      await implementerSpawn(spawnIssueSession, worktreeGitRoots, true)(agent, worktree, seed, session, onSeedSent, typeSeedUntilMs);
      // Its cell may have been closed: an open grid gives it one again.
      await placedSessionsHydrated;
      unmarkPlaced(session);
    } finally {
      claim.release();
    }
  };

const startWorkOnHost: IssueSessionRouteDeps["startWork"] = (repo, issue, dir, spawnSeeded, { title }) =>
  startIssueWork(repo, issue, dir, {
    ...{ spawnSeeded: whereNobodyWorks(repo, dir, spawnSeeded), occupancyOf: certainOccupancy },
    // Its title names the branch. Its text would only go into the draft, which an implementer is not given.
    ...(title === null ? {} : { fetchIssue: async () => ({ number: issue, title, body: "" }) }),
  });

const closedAs = async (deps: IssueSessionCloseDeps, entry: IssueSession, how: CloseHow): Promise<string> =>
  closeSummary(entry, await closeImplementer(deps, entry, how));

const absentEnds = (closeDeps: IssueSessionCloseDeps, watch: IssueSessionWatchDeps): AbsentEnds => ({
  close: (entry) => closeFinished({ closeFinished: (absent) => closedAs(closeDeps, absent, { isAbsent: true }) }, entry),
  tell: (entry, event, closed) => tellStarter(watch, entry, event, closed),
});

/** startIssueSession, the watch over its implementers, and closeIssueSession, which reaches the
 *  review loops so an implementer's reviewers close with it. */
export function mountIssueSessions(app: Express, host: IssueSessionsHost): SavedIssueWork {
  const { ask, review, cloneOf } = host;
  const issueSessions = new Map<string, IssueSession>();
  const closing = new Map<string, Promise<void>>();
  const leaving = new Map<symbol, string>();
  const queue: IssueQueueOnHost = issueQueueOnHost({
    sessions: issueSessions,
    starter: () => starter,
    repoRefusal: (repo) => queueRefusal(repo, host),
    closing,
    ends: () => absentEnds(closeDeps, watch),
    lookAtSessions: async () => !host.areReviewsSettling() && heldSessions.look(),
  });
  const closeDeps: IssueSessionCloseDeps = {
    ...{ sessions: issueSessions, closing, leaving, ...review, takeStock: queue.notReady },
    ...{ isGone: isGoneOnHost, isEnding, lookAtSessions: heldSessions.look, noteClosed: queue.noteClosed, goesOnIn: queue.goesOnIn },
    isWorktreeNeeded: queue.isWorktreeNeeded,
    isTakenOver: (entry) =>
      starter.isStarting(entry) || [...issueSessions.values()].some((other) => other.finished === null && isSameRealPath(other.worktree, entry.worktree)),
    removeWorktree: (of) => removeImplementerWorktree(of, { isInUse: isWorktreeInUse, repoOf: repoForDir }),
  };
  mountIssueSessionCloseRoute(app, closeDeps);
  keepIssueWork({ sessions: issueSessions, loops: review.loops, isRunning: isAtWorkOnHost });
  const starter = mountIssueSessionRoutes(app, {
    sessions: issueSessions,
    leaving,
    isRunning: isAtWorkOnHost,
    isGitHub,
    limit: getMaxIssueSessions,
    cloneOf,
    reviewRefusal: (repo, dir) => reviewRefusal(host.reviewSettingsIn(repo, dir)),
    newSessionId: randomUUID,
    startWork: startWorkOnHost,
    spawn: implementerSpawn(host.spawnIssueSession, worktreeGitRoots),
    goOn: goOnOnHost(host, (session) => endReviewsOf(closeDeps, session)),
    recordSpawn: spawnedSessions.recordSpawn,
    markVisible,
    records: queue,
    now: () => Date.now(),
  });
  mountIssueQueueTool(app, queue);
  const watch: IssueSessionWatchDeps = {
    sessions: issueSessions,
    isRunning: isAtWorkOnHost,
    lookAtSessions: heldSessions.look,
    prOf: fetchBranchPr,
    blocked: (session) => inputHeld(ask, session),
    deliver: async (parent, text, ended) => {
      await deliverWhenFree(ask, parent, text, until(ended), "startIssueSession");
    },
    tellHeld: (notice) => tellOfHold(ask, notice, "startIssueSession"),
    noteEnded: queue.noteEnded,
    closeFinished: (entry) => closedAs(closeDeps, entry, { holdsPlace: true }),
  };
  const start = (): void => {
    startIssueQueue(queue);
    startIssueSessionWatch(watch);
  };
  return { queue, start };
}
