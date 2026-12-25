// The board's view of a cell and its reply box (#3185): the cell's screen as plain text, and one
// line typed into it with Enter. The same capture and the same sender the phone's remote view uses,
// so no second judgement about which bytes reach a terminal is made here.
//
// POST is a write into a live terminal, so it keeps a same-origin check of its own on top of the
// central gate, as the other routes that start or drive a process do.
import type { Express, Request, Response } from "express";
import type { AskQuestionEvent } from "../../common/askQuestion.js";
import type { TerminalHistoryResponse } from "../../common/terminalHistory.js";
import { InputBlockedError, type SendOptions } from "../backends/remoteHost/terminalInput.js";
import { SESSION_ID_RE } from "../config/env.js";
import { readReplyRequest } from "./terminalReply.js";
import { admitTypedText, hangUpOf } from "./typedTextRequest.js";

export interface TerminalReplyRouteDeps {
  /** Exact: tmux resolves a target by prefix, so this must not ask tmux by name. */
  sessionExists: (sessionId: string) => Promise<boolean>;
  captureScreen: (sessionId: string) => Promise<{ screen: string }>;
  /** Everything a session's terminal still holds, or null when only the browser holds it. */
  captureHistory: (sessionId: string) => Promise<string | null>;
  /** The question dialog the session is blocked on, from the tool-call history the hooks record
   *  whether or not the question pane is on. */
  openQuestion: (sessionId: string) => Promise<AskQuestionEvent | null>;
  /** Resolves once the Enter has gone out; rejects when the session has no live terminal here, and
   *  with InputBlockedError when `blocked` says no at either write. */
  sendReply: (sessionId: string, text: string, options: SendOptions) => Promise<unknown>;
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
}

const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;

/** A read of one session's terminal: refused for a malformed id and for a session this host does not hold. */
const terminalRead =
  (deps: TerminalReplyRouteDeps, read: (sessionId: string) => Promise<object>) =>
  async (req: Request<{ sessionId: string }>, res: Response): Promise<unknown> => {
    const { sessionId } = req.params;
    if (!SESSION_ID_RE.test(sessionId)) return res.status(400).json({ error: "invalid sessionId" });
    if (!(await deps.sessionExists(sessionId))) return res.status(HTTP_NOT_FOUND).json({ error: "no such session on this host" });
    try {
      return res.json(await read(sessionId));
    } catch (err) {
      return res.status(500).json({ error: String(err) });
    }
  };

export function mountTerminalReplyRoutes(app: Express, deps: TerminalReplyRouteDeps): void {
  // The Host this was addressed to is checked app-wide before any route (host-guard.ts, #3188).
  app.get(
    "/api/terminal/:sessionId/screen",
    terminalRead(deps, async (sessionId) => ({ screen: (await deps.captureScreen(sessionId)).screen })),
  );
  app.get(
    "/api/terminal/:sessionId/history",
    terminalRead(deps, async (sessionId): Promise<TerminalHistoryResponse> => ({ text: await deps.captureHistory(sessionId) })),
  );

  app.post("/api/terminal/:sessionId/reply", async (req, res) => {
    const request = admitTypedText(req, res, deps.isAllowedOrigin, () => readReplyRequest(req.params.sessionId, req.body));
    if (!request) return;
    const isGivenUp = hangUpOf(res);
    // Asked by the sender itself, right before the paste and again right before the Enter — not
    // trusted from the browser, and not checked once up front: a dialog can open after the page last
    // asked, or while this send waits its turn in the session's chain.
    const blocked = async (): Promise<boolean> => (await deps.openQuestion(request.sessionId)) !== null;
    try {
      await deps.sendReply(request.sessionId, request.text, { blocked, isGivenUp });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof InputBlockedError) {
        const error = err.afterPaste
          ? "a dialog opened in this terminal before the Enter: your reply is in its input box, not sent. Answer the dialog and press Enter there; do not send it again"
          : "nothing was typed: a question, a permission request or a screen of the agent's start is open in this terminal, or its first instructions are still to be typed. Answer what is open; if nothing is, try again later";
        return res.status(HTTP_CONFLICT).json({ error, reason: "question-open" });
      }
      res.status(HTTP_CONFLICT).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
