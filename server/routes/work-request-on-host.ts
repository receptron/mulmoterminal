// The request box (#4361) on this server's own sessions and clones.
import type { Express } from "express";
import { githubRepoName } from "../../common/repoEntry.js";
import { getCwdPresets, getRepoDirs } from "../config/config-routes.js";
import { CLAUDE_CWD } from "../config/env.js";
import { repoDirsFromPresets } from "../git/repo-dirs.js";
import { promptCounts } from "../session/registry.js";
import { showQuietly } from "../session/unplaced-announce.js";
import { noteUserSession } from "../session/user-sessions.js";
import { mountWorkRequestRoute, type WorkRequestDeps } from "./work-request-routes.js";

export interface WorkRequestsHost extends Pick<WorkRequestDeps, "isAllowedOrigin"> {
  spawnIssueSession: WorkRequestDeps["spawnSession"];
}

/** The issue queue works on GitHub alone. */
const githubReposHere = async (): Promise<string[]> =>
  (await repoDirsFromPresets(getCwdPresets(), getRepoDirs())).flatMap(({ repo }) => githubRepoName(repo) ?? []);

const hasTakenPrompt = (session: string): boolean => (promptCounts.get(session) ?? 0) > 0;

export function mountWorkRequests(app: Express, { isAllowedOrigin, spawnIssueSession }: WorkRequestsHost): void {
  mountWorkRequestRoute(app, {
    isAllowedOrigin,
    workspace: CLAUDE_CWD,
    repos: githubReposHere,
    spawnSession: spawnIssueSession,
    noteUserSession,
    showQuietly,
    hasTakenPrompt,
  });
}
