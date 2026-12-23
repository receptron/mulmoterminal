// The askUser tool, and the user's answer to it (#4229).
import type { Express, Request, Response } from "express";
import { ASKED_CHANNEL, askAnswerMessage, askDismissedMessage, parseAskRequest, readAskAnswer, type AskedQuestion } from "../../common/askUser.js";
import { isRecord } from "../../common/isRecord.js";
import { SESSION_HEADER, sessionIdFromHeader } from "../backends/files/presentPathRoot.js";
import { SESSION_ID_RE } from "../config/env.js";
import { messageOf } from "../errors.js";
import type { AnswerRefusal, AskedQuestions, SeenQuestion, Send, SendOutcome } from "../session/asked/asked-questions.js";
import { requestOriginAllowed, type OriginPredicate } from "./same-origin-guard.js";

export interface AskUserRouteDeps {
  asked: AskedQuestions;
  /** MulmoTerminal knows an agent runs there. A shell would run the answer as a command. */
  takesAnswers: (session: string) => boolean;
  /** Asked as a request arrives, before anything is awaited: the answer is for the terminal attached then. */
  typingInto: (session: string) => (text: string) => Promise<SendOutcome>;
  publish: (channel: string, data: unknown) => void;
  isAllowedOrigin: OriginPredicate;
}

const HTTP_BAD_REQUEST = 400;
const HTTP_FORBIDDEN = 403;
const HTTP_CONFLICT = 409;

const NO_AGENT =
  "askUser cannot be used here: MulmoTerminal knows of no agent in this terminal (a shell is none, whatever runs in it), so an answer cannot be typed in. Ask in your reply instead.";
const ASKED = "The question is on the user's Overview. Finish your turn now; the answer arrives as their next message.";

/** MUST precede mountAllRoutes' /api/plugin/:toolName catch-all. */
export function mountAskUserTool(app: Express, { asked, publish, takesAnswers }: AskUserRouteDeps): void {
  app.post("/api/plugin/askUser", async (req, res) => {
    const session = sessionIdFromHeader(req.get(SESSION_HEADER));
    if (!session) return res.json({ message: "askUser works only from a MulmoTerminal terminal." });
    if (!takesAnswers(session)) return res.json({ message: NO_AGENT });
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

const refuse = (res: Response, reason: AnswerRefusal): null => {
  res.status(HTTP_CONFLICT).json({ reason });
  return null;
};

function readSeen(req: Request): SeenQuestion | null {
  const session = String(req.params.sessionId);
  const { id, attempts } = isRecord(req.body) ? req.body : {};
  return SESSION_ID_RE.test(session) && typeof id === "string" && typeof attempts === "number" ? { session, id, attempts } : null;
}

/** The question the request names, as its user saw it, or null once the request has been refused. */
async function questionFor(req: Request, res: Response, deps: AskUserRouteDeps): Promise<AskedQuestion | null> {
  if (!requestOriginAllowed(req, deps.isAllowedOrigin)) {
    res.status(HTTP_FORBIDDEN).end();
    return null;
  }
  const seen = readSeen(req);
  if (!seen) {
    res.status(HTTP_BAD_REQUEST).json({ error: "a session, the question's id and its attempts are required" });
    return null;
  }
  try {
    const question = await deps.asked.of(seen.session);
    return question?.id === seen.id ? { ...question, attempts: seen.attempts } : refuse(res, "gone");
  } catch (err) {
    console.warn(`[asked] could not read the questions: ${messageOf(err)}`);
    return refuse(res, "unsaved");
  }
}

async function settle(res: Response, { asked, publish }: AskUserRouteDeps, seen: SeenQuestion, send: Send): Promise<void> {
  const outcome = await asked.settle(seen, send);
  publish(ASKED_CHANNEL, { session: seen.session });
  if (outcome === "sent") res.json({ ok: true });
  else res.status(HTTP_CONFLICT).json({ reason: outcome });
}

export function mountAskAnswerRoutes(app: Express, deps: AskUserRouteDeps): void {
  app.post("/api/asked/:sessionId/answer", async (req, res) => {
    const type = deps.typingInto(req.params.sessionId);
    const question = await questionFor(req, res, deps);
    if (!question) return;
    const answer = readAskAnswer(req.body, question);
    if (!answer) return res.status(HTTP_BAD_REQUEST).json({ error: "one option or the user's own words are required" });
    await settle(res, deps, question, () => type(askAnswerMessage(question, answer)));
  });
  app.post("/api/asked/:sessionId/dismiss", async (req, res) => {
    const type = deps.typingInto(req.params.sessionId);
    const question = await questionFor(req, res, deps);
    if (!question) return;
    // Gone whether or not the agent could be told: its terminal may have ended for good.
    await settle(res, deps, question, async () => {
      // The answer may still be in the input box, and this would submit it.
      if (question.status !== "unknown") await type(askDismissedMessage(question));
      return "sent";
    });
  });
}
