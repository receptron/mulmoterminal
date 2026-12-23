// The askUser tool, and the user's answer to it (#4229).
import type { Express, Request, Response } from "express";
import { ASKED_CHANNEL, askAnswerMessage, askDismissedMessage, parseAskRequest, readAskAnswer, type AskedQuestion } from "../../common/askUser.js";
import { isRecord } from "../../common/isRecord.js";
import { SESSION_HEADER, sessionIdFromHeader } from "../backends/files/presentPathRoot.js";
import { SESSION_ID_RE } from "../config/env.js";
import { messageOf } from "../errors.js";
import type { AnswerRefusal, AskedQuestions, Send, SendOutcome } from "../session/asked/asked-questions.js";
import { requestOriginAllowed, type OriginPredicate } from "./same-origin-guard.js";

export interface AskUserRouteDeps {
  asked: AskedQuestions;
  /** MulmoTerminal knows an agent runs there. A shell would run the answer as a command. */
  takesAnswers: (session: string) => boolean;
  type: (session: string, text: string) => Promise<SendOutcome>;
  publish: (channel: string, data: unknown) => void;
  isAllowedOrigin: OriginPredicate;
}

const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;

const IN_A_SHELL = "askUser cannot be used here: this terminal is a shell to MulmoTerminal, so an answer cannot be typed in. Ask in your reply instead.";
const ASKED = "The question is on the user's Overview. Finish your turn now; the answer arrives as their next message.";

/** MUST precede mountAllRoutes' /api/plugin/:toolName catch-all. */
export function mountAskUserTool(app: Express, { asked, publish, takesAnswers }: AskUserRouteDeps): void {
  app.post("/api/plugin/askUser", async (req, res) => {
    const session = sessionIdFromHeader(req.get(SESSION_HEADER));
    if (!session) return res.json({ message: "askUser works only from a MulmoTerminal terminal." });
    if (!takesAnswers(session)) return res.json({ message: IN_A_SHELL });
    const request = parseAskRequest(req.body);
    if (typeof request === "string") return res.json({ message: request });
    try {
      await asked.ask(session, request);
    } catch (err) {
      return res.json({ message: `The question could not be saved, so the user has not been asked: ${messageOf(err)}` });
    }
    publish(ASKED_CHANNEL, { session });
    return res.json({ message: ASKED });
  });
}

/** The open question the request names, or null once it has been refused. */
async function questionFor(req: Request, res: Response, deps: AskUserRouteDeps): Promise<AskedQuestion | null> {
  if (!requestOriginAllowed(req, deps.isAllowedOrigin)) {
    res.status(HTTP_FORBIDDEN).end();
    return null;
  }
  const session = String(req.params.sessionId);
  const id = isRecord(req.body) ? req.body.id : null;
  if (!SESSION_ID_RE.test(session) || typeof id !== "string") {
    res.status(HTTP_BAD_REQUEST).json({ error: "a session and the question's id are required" });
    return null;
  }
  const question = await deps.asked.of(session);
  if (question?.id === id) return question;
  res.status(HTTP_CONFLICT).json({ reason: "gone" satisfies AnswerRefusal });
  return null;
}

async function settle(res: Response, { asked, publish }: AskUserRouteDeps, { session, id }: AskedQuestion, send: Send): Promise<void> {
  const outcome = await asked.settle(session, id, send);
  publish(ASKED_CHANNEL, { session });
  if (outcome === "sent") res.json({ ok: true });
  else res.status(HTTP_CONFLICT).json({ reason: outcome });
}

export function mountAskAnswerRoutes(app: Express, deps: AskUserRouteDeps): void {
  app.post("/api/asked/:sessionId/answer", async (req, res) => {
    const question = await questionFor(req, res, deps);
    if (!question) return;
    const answer = readAskAnswer(req.body, question);
    if (!answer) return res.status(HTTP_BAD_REQUEST).json({ error: "one option or the user's own words are required" });
    await settle(res, deps, question, () => deps.type(question.session, askAnswerMessage(question, answer)));
  });
  app.post("/api/asked/:sessionId/dismiss", async (req, res) => {
    const question = await questionFor(req, res, deps);
    if (!question) return;
    // Gone whether or not the agent could be told: its terminal may have ended for good.
    await settle(res, deps, question, async () => {
      await deps.type(question.session, askDismissedMessage(question));
      return "sent";
    });
  });
}
