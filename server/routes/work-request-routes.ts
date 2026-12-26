// POST /api/work-request — what the user wants done, in their own words (#4361). The server splits nothing itself: it starts
// a session in the workspace, with the bundled skill that files the issues and queues them.
import { setTimeout as sleep } from "node:timers/promises";
import type { Express } from "express";
import { isRecord } from "../../common/isRecord.js";
import { MAX_REQUEST_CHARS, readRequestText, REQUEST_SKILL, type RequestAnswer } from "../../common/workRequest.js";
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
  /** The session's agent has reported a prompt. */
  hasTakenPrompt: (session: string) => boolean;
  /** How long its agent may take to be ready for the text. */
  readyWithinMs?: number;
}

const HTTP = { ok: 200, badRequest: 400, forbidden: 403, failed: 500, notReady: 503 } as const;

/** With the start itself, less than the page waits for an answer (SLOW_COMMAND_TIMEOUT_MS). */
const READY_WITHIN_MS = 45_000;
const LOOK_AGAIN_MS = 100;

/** Names the skill in words, for it is pasted, and a pasted `/command` need not be taken for one. It arrives as a single line. */
export function requestTurn(text: string, repos: readonly string[]): string {
  const known = repos.length > 0 ? repos.join(", ") : "none";
  return `Use the ${REQUEST_SKILL} skill for the request at the end. Repositories with a clone on this machine: ${known}. The request, as the user wrote it: ${text}`;
}

/** Claude is given the text a while after its start, and not at all while it asks whether to trust the folder. At a login or another
 *  screen of its own the text is typed and lost, so only its own word that it took a prompt counts. */
async function handOver(text: string, deps: WorkRequestDeps): Promise<RequestAnswer> {
  const untilMs = Date.now() + (deps.readyWithinMs ?? READY_WITHIN_MS);
  const turn = requestTurn(text, await deps.repos());
  const typed = { isTyped: false };
  const onSeedSent = (): void => {
    typed.isTyped = true;
  };
  const { sessionId } = await deps.spawnSession("claude", deps.workspace, turn, true, null, { allTools: true, onSeedSent, typeSeedUntilMs: untilMs });
  deps.noteUserSession(sessionId);
  deps.showQuietly(sessionId, "claude", deps.workspace);
  while (!deps.hasTakenPrompt(sessionId) && Date.now() < untilMs) await sleep(LOOK_AGAIN_MS);
  if (deps.hasTakenPrompt(sessionId)) return "sent";
  return typed.isTyped ? "unsure" : "waiting";
}

export function mountWorkRequestRoute(app: Express, deps: WorkRequestDeps): void {
  app.post("/api/work-request", async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(HTTP.forbidden).end();
    const body: unknown = req.body;
    const text = readRequestText(isRecord(body) ? body.text : undefined);
    if (text === null) return res.status(HTTP.badRequest).json({ error: `a request of 1 to ${MAX_REQUEST_CHARS} characters is required` });
    const say = (status: number, answer: RequestAnswer) => res.status(status).json({ answer });
    try {
      const answer = await handOver(text, deps);
      return say(answer === "sent" ? HTTP.ok : HTTP.notReady, answer);
    } catch (err) {
      console.error(`[work-request] could not start a session for a request: ${messageOf(err)}`);
      return say(HTTP.failed, "refused");
    }
  });
}
