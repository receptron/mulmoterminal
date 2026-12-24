// startIssueSession, closeIssueSession, the issue queue and the watch over their implementers, on this server.
import type { Express } from "express";
import { forgeFromRepoEntry } from "../git/forge-host.js";
import { removeImplementerWorktree } from "../git/implementer-worktree.js";
import { startIssueWork } from "../git/issue-work.js";
import { fetchBranchPr } from "../git/pr-of-branch.js";
import { worktreeGitRoots } from "../git/worktree-git-dirs.js";
import { issueQueueOnHost, isAtWorkOnHost, startIssueQueue } from "../queue/issue-queue-on-host.js";
import type { IssueQueueOnHost } from "../queue/issue-queue.js";
import type { ReviewSettings } from "../../common/reviewSettings.js";
import { deliverWhenFree, inputHeld, until, untilOpen } from "./deliverWhenFree.js";
import { tellOfHold, type HoldNoticeDeps } from "./holdNotice.js";
import { mountIssueQueueTool } from "./issue-queue-routes.js";
import { closeImplementer, mountIssueSessionCloseRoute, type IssueSessionCloseDeps } from "./issue-session-close.js";
import { implementerSpawn, mountIssueSessionRoutes } from "./issue-session-routes.js";
import { startIssueSessionWatch } from "./issue-session-watch.js";
import { keepIssueWork } from "./issue-work-kept.js";
import { closeSummary } from "./issueSessionClose.js";
import type { IssueSession } from "./issueSessions.js";
import { getMaxIssueSessions } from "../config/config-routes.js";
import { markUnplacedSession } from "../session/registry.js";
import { ptys } from "../session/registry.js";
import { spawnedSessions } from "../session/spawned-sessions.js";
import { startedSessions } from "../session/started-sessions.js";
import type { SpawnIssueSession } from "../session/spawn/issue-session-spawn.js";

export interface IssueSessionsHost {
  spawnIssueSession: SpawnIssueSession;
  ask: HoldNoticeDeps;
  review: Pick<IssueSessionCloseDeps, "loops" | "close" | "dropWorkspace">;
  cloneOf: (repo: string) => Promise<string | null>;
  /** A repository's declared review settings, or why there are none. */
  reviewSettingsOf: (repo: string) => Promise<ReviewSettings | string>;
}

const isGitHub = (repo: string): boolean => forgeFromRepoEntry(repo)?.kind === "github";

/** Why the issue queue takes no issue of this repository: its implementer would have nowhere to work, or stop at its review. */
async function queueRefusal(repo: string, { cloneOf, reviewSettingsOf }: IssueSessionsHost): Promise<string | null> {
  if (!isGitHub(repo)) return `${repo} is not a GitHub repository; the implementer's skill reads issues and pull requests with gh.`;
  if ((await cloneOf(repo)) === null) return `${repo} has no clone configured here, so there is nowhere to cut a worktree.`;
  const settings = await reviewSettingsOf(repo);
  return typeof settings === "string" ? settings : null;
}

/** startIssueSession, the watch over its implementers, and closeIssueSession, which reaches the
 *  review loops so an implementer's reviewers close with it. */
export function mountIssueSessions(app: Express, host: IssueSessionsHost): void {
  const { ask, review, cloneOf } = host;
  const issueSessions = new Map<string, IssueSession>();
  const queue: IssueQueueOnHost = issueQueueOnHost({ sessions: issueSessions, starter: () => starter, repoRefusal: (repo) => queueRefusal(repo, host) });
  const closeDeps = { sessions: issueSessions, ...review, removeWorktree: removeImplementerWorktree };
  mountIssueSessionCloseRoute(app, closeDeps);
  keepIssueWork({ sessions: issueSessions, loops: review.loops, isRunning: isAtWorkOnHost });
  const starter = mountIssueSessionRoutes(app, {
    sessions: issueSessions,
    isRunning: isAtWorkOnHost,
    isGitHub,
    limit: getMaxIssueSessions,
    cloneOf,
    startWork: (repo, issue, dir, spawnSeeded) => startIssueWork(repo, issue, dir, { spawnSeeded }),
    spawn: implementerSpawn(host.spawnIssueSession, worktreeGitRoots),
    recordSpawn: (child, parent) => (parent === null ? startedSessions.note(child) : spawnedSessions.recordSpawn(child, parent)),
    markVisible: (session, agent) => markUnplacedSession(session, agent, true, ptys.get(session)?.cwd),
    records: queue,
    now: () => Date.now(),
  });
  mountIssueQueueTool(app, queue);
  startIssueQueue(queue);
  startIssueSessionWatch({
    sessions: issueSessions,
    isRunning: isAtWorkOnHost,
    prOf: fetchBranchPr,
    blocked: (session) => inputHeld(ask, session),
    deliver: async (parent, text, ended) => {
      await untilOpen(() => ptys.has(parent), ended, ask.sleep);
      await deliverWhenFree(ask, parent, text, until(ended), "startIssueSession");
    },
    tellHeld: async (notice) => {
      await untilOpen(() => ptys.has(notice.to), notice.over, ask.sleep);
      await tellOfHold(ask, notice, "startIssueSession");
    },
    noteEnded: queue.noteEnded,
    closeFinished: async (entry) => closeSummary(entry, await closeImplementer(closeDeps, entry)),
  });
}
