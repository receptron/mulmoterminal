// The chat view's send (#3610): one message typed into a session by the HOST, which refuses when
// the session is waiting on a dialog. See common/chatSend.ts for why this is not a browser write.
//
// The check is the sender's own, made right before the paste and again right before the Enter, in
// the session's chain — the mechanism the board's reply already uses (terminal-reply-routes.ts).
// Here it is wider: a permission prompt blocks as well as a question, because the chat shows
// neither and a message typed into either one picks an option. A startup screen blocks too, for
// the same reason (session/agent-startup.ts).
//
// Never forwarded to a remote host: the chat view is not offered on a remote cell.
import type { Express, Response } from "express";
import type { AskQuestionEvent } from "../../common/askQuestion.js";
import { CHAT_DIALOG_OPEN, CHAT_MAX_CHARS, CHAT_MAY_BE_TYPED, CHAT_TYPED_NOT_SENT } from "../../common/chatSend.js";
import { isRecord } from "../../common/isRecord.js";
import { InputBlockedError, SubmitLostError, type SendOptions } from "../backends/remoteHost/terminalInput.js";
import { sanitizeTerminalLines } from "../../common/terminalLines.js";
import { SESSION_ID_RE } from "../config/env.js";
import { messageOf } from "../errors.js";
import { requestOriginAllowed } from "./same-origin-guard.js";
import { admitTypedText } from "./typedTextRequest.js";

export interface ChatSendRouteDeps {
  openQuestion: (sessionId: string) => Promise<AskQuestionEvent | null>;
  /** The session's newest hook says it is waiting on a dialog (a permission prompt included). */
  permissionPending: (sessionId: string) => boolean;
  /** The session's agent was started and no hook has been heard from it since: it may be at a
   *  login or the trust dialog, which no hook reports (session/agent-startup.ts). */
  atStartupScreen: (sessionId: string) => boolean;
  /** Resolves once the Enter has gone out; rejects when the session has no live terminal here, and
   *  with InputBlockedError when `blocked` says no at either write. */
  sendChat: (sessionId: string, text: string, options: SendOptions) => Promise<unknown>;
  /** The chat's Stop, typed in the same queue as `sendChat`. Whether the Escape was written: never once `isGivenUp`. */
  interruptChat: (sessionId: string, isGivenUp: () => boolean) => Promise<boolean>;
  isAllowedOrigin: (origin: string | undefined, remoteAddress: string | undefined) => boolean;
}

const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;
const HTTP_PAYLOAD_TOO_LARGE = 413;

export type ChatSendRequest = { ok: true; sessionId: string; text: string } | { ok: false; status: number; error: string };

/** The session named in the path and the text in the body, or why they are refused. */
export function readChatSendRequest(sessionId: string, body: unknown): ChatSendRequest {
  if (!SESSION_ID_RE.test(sessionId)) return { ok: false, status: HTTP_BAD_REQUEST, error: "invalid sessionId" };
  const text = isRecord(body) && typeof body.text === "string" ? body.text : null;
  if (text === null) return { ok: false, status: HTTP_BAD_REQUEST, error: "text is required" };
  if (text.length > CHAT_MAX_CHARS) return { ok: false, status: HTTP_PAYLOAD_TOO_LARGE, error: `text is longer than ${CHAT_MAX_CHARS} characters` };
  if (sanitizeTerminalLines(text) === "") return { ok: false, status: HTTP_BAD_REQUEST, error: "text has nothing to type" };
  return { ok: true, sessionId, text };
}

// Whether the caller hung up: "close" also ends a response that was written.
function hangUpOf(res: Response): () => boolean {
  let isClosed = false;
  res.on("close", () => (isClosed = !res.writableEnded));
  return () => isClosed;
}

// Stop. Typed by the host rather than over the browser's terminal socket, so that it and the sends
// around it reach the PTY in the order they were made (common/chatSend.ts `chatInterruptPath`).
function mountChatInterruptRoute(app: Express, deps: ChatSendRouteDeps): void {
  app.post("/api/terminal/:sessionId/chat-interrupt", async (req, res) => {
    if (!requestOriginAllowed(req, deps.isAllowedOrigin)) return res.status(HTTP_FORBIDDEN).end();
    const { sessionId } = req.params;
    if (!SESSION_ID_RE.test(sessionId)) return res.status(HTTP_BAD_REQUEST).json({ error: "invalid sessionId" });
    if (await deps.interruptChat(sessionId, hangUpOf(res))) return res.json({ ok: true });
    res.status(HTTP_CONFLICT).json({ error: `session ${sessionId} did not confirm the Escape` });
  });
}

export function mountChatSendRoute(app: Express, deps: ChatSendRouteDeps): void {
  mountChatInterruptRoute(app, deps);
  app.post("/api/terminal/:sessionId/chat", async (req, res) => {
    const request = admitTypedText(req, res, deps.isAllowedOrigin, () => readChatSendRequest(req.params.sessionId, req.body));
    if (!request) return;
    // The question lookup may read the disk, so it goes FIRST and the permission state is read after
    // it, synchronously, as the last thing before the sender writes: a permission hook that arrives
    // while the lookup is out is then seen, rather than missed by a check made before the wait.
    const isGivenUp = hangUpOf(res);
    let isTyped = false;
    const blocked = async (): Promise<boolean> => {
      // Whoever sent it was told to look before sending again. Once it is in the box, its Enter still belongs to it.
      if (isGivenUp() && !isTyped) return true;
      const question = await deps.openQuestion(request.sessionId);
      const isBlocked = question !== null || deps.permissionPending(request.sessionId) || deps.atStartupScreen(request.sessionId);
      isTyped ||= !isBlocked;
      return isBlocked;
    };
    try {
      await deps.sendChat(request.sessionId, request.text, { blocked, multiline: true });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof InputBlockedError) {
        // Two different refusals. Before the paste nothing was typed; after it the message is
        // sitting in the input box with its Enter withheld, and saying "nothing was typed" would
        // have the chat offer it again, to be typed on top of itself.
        return err.afterPaste
          ? res
              .status(HTTP_CONFLICT)
              .json({ error: "a dialog opened before the message was submitted — it is in the terminal's input box", reason: CHAT_TYPED_NOT_SENT })
          : res.status(HTTP_CONFLICT).json({ error: "the session is waiting on a dialog — answer it first", reason: CHAT_DIALOG_OPEN });
      }
      res.status(HTTP_CONFLICT).json({ error: messageOf(err), ...(err instanceof SubmitLostError ? { reason: CHAT_MAY_BE_TYPED } : {}) });
    }
  });
}
