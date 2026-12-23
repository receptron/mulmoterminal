import type { Express } from "express";
import { mountOverviewRoute } from "./overview-routes.js";
import { openAskedQuestions } from "../session/asked/asked-on-host.js";
import { buildOverview } from "../session/overview/buildOverview.js";
import { observeSessions, type SessionReads } from "../session/overview/observeSessions.js";
import { visibleScreenText } from "../session/permissionPane.js";

/** The Overview screen (#4225): every session stopped on the user, over every project. */
export function mountOverviewOnHost(app: Express, callsOf: SessionReads["callsOf"]): void {
  mountOverviewRoute(app, {
    read: async () => buildOverview(await observeSessions({ callsOf, screenOf: visibleScreenText, asked: openAskedQuestions })),
  });
}
