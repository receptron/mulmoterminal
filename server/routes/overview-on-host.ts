import type { Express } from "express";
import type { QueuedIssue } from "../../common/issueQueue.js";
import { messageOf } from "../errors.js";
import { mountOverviewRoute } from "./overview-routes.js";
import { askedQuestions } from "../session/asked/asked-on-host.js";
import { buildOverview } from "../session/overview/buildOverview.js";
import { observeSessions, type SessionReads } from "../session/overview/observeSessions.js";
import { agentScreenText } from "../session/permissionPane.js";

/** The queue answers only once what it is saving is on the disk. Shorter than the page waits for the whole answer. */
const QUEUE_WAIT_MS = 3000;

// The questions are shown all the same.
async function orNull(issues: Promise<QueuedIssue[]>): Promise<QueuedIssue[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${QUEUE_WAIT_MS} ms`)), QUEUE_WAIT_MS);
  });
  try {
    return await Promise.race([issues, late]);
  } catch (err) {
    console.warn(`[api] /api/overview has no issue queue: ${messageOf(err)}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The Overview screen (#4225): every session stopped on the user, over every project. */
export function mountOverviewOnHost(app: Express, callsOf: SessionReads["callsOf"], issues: () => Promise<QueuedIssue[]>): void {
  mountOverviewRoute(app, {
    read: async () => {
      const [sessions, queued] = await Promise.all([observeSessions({ callsOf, screenOf: agentScreenText, asked: askedQuestions.all }), orNull(issues())]);
      return { ...buildOverview(sessions), issues: queued };
    },
  });
}
