// POST /api/work-request — what the user wants done, in their own words (#4361). The server splits nothing itself: it starts
// a session in the workspace, with the bundled skill that files the issues and queues them.
import type { Express } from "express";
import { isRecord } from "../../common/isRecord.js";
import { MAX_REQUEST_CHARS, readRequestText, REQUEST_SKILL } from "../../common/workRequest.js";
import { messageOf } from "../errors.js";
import type { SpawnIssueSession } from "../session/spawn/issue-session-spawn.js";
import { requestOriginAllowed } from "./same-origin-guard.js";

export interface WorkRequestDeps {
  isAllowedOrigin: Parameters<typeof requestOriginAllowed>[1];
  workspace: string;
  /** Those with a clone here, as `owner/repo`. */
  repos: () => Promise<string[]>;
  spawnSession: SpawnIssueSession;
  /** What it queues counts as the user's own. */
  noteUserSession: (session: string) => void;
  /** It gets a cell, and the user stays where they are. */
  showQuietly: (session: string, agent: "claude", cwd: string) => void;
}

const HTTP = { badRequest: 400, forbidden: 403, failed: 500 } as const;

/** Names the skill in words, for it is pasted, and a pasted `/command` need not be taken for one. It arrives as a single line. */
export function requestTurn(text: string, repos: readonly string[]): string {
  const known = repos.length > 0 ? repos.join(", ") : "none";
  return `Use the ${REQUEST_SKILL} skill for the request at the end. Repositories with a clone on this machine: ${known}. The request, as the user wrote it: ${text}`;
}

export function mountWorkRequestRoute(app: Express, deps: WorkRequestDeps): void {
  app.post("/api/work-request", async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(HTTP.forbidden).end();
    const body: unknown = req.body;
    const text = readRequestText(isRecord(body) ? body.text : undefined);
    if (text === null) return res.status(HTTP.badRequest).json({ error: `a request of 1 to ${MAX_REQUEST_CHARS} characters is required` });
    try {
      const turn = requestTurn(text, await deps.repos());
      const { sessionId } = await deps.spawnSession("claude", deps.workspace, turn, true, null, { allTools: true });
      deps.noteUserSession(sessionId);
      deps.showQuietly(sessionId, "claude", deps.workspace);
      return res.json({ session: sessionId });
    } catch (err) {
      console.error(`[work-request] could not start a session for a request: ${messageOf(err)}`);
      return res.status(HTTP.failed).json({ error: "the session could not be started" });
    }
  });
}
