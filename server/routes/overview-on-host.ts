import type { Express } from "express";
import type { QueuedIssue } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import { mountOverviewRoute } from "./overview-routes.js";
import { askedQuestions } from "../session/asked/asked-on-host.js";
import { buildOverview } from "../session/overview/buildOverview.js";
import { observeSessions, type SessionReads } from "../session/overview/observeSessions.js";
import { agentScreenText } from "../session/permissionPane.js";

// The questions are shown all the same.
const orNull = (issues: Promise<QueuedIssue[]>): Promise<QueuedIssue[] | null> =>
  issues.catch((err: unknown) => {
    console.warn(`[api] /api/overview has no issue queue: ${messageOf(err)}`);
    return null;
  });

/** The Overview screen (#4225): every session stopped on the user, over every project. */
export function mountOverviewOnHost(app: Express, callsOf: SessionReads["callsOf"], issues: () => Promise<QueuedIssue[]>): void {
  mountOverviewRoute(app, {
    read: async () => {
      const [sessions, queued] = await Promise.all([observeSessions({ callsOf, screenOf: agentScreenText, asked: askedQuestions.all }), orNull(issues())]);
      return { ...buildOverview(sessions), issues: queued };
    },
  });
}
