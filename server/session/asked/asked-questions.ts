// The questions agents have put to the user (#4229), one per session, and what became of each answer. The one
// owner of that state: the routes and the Overview only ask it.
import { randomUUID } from "node:crypto";
import type { AskedQuestion, AskFailure, AskRequest, AskStatus } from "../../../common/askUser.js";
import { createAskedStore, type AskedQuestionsFile, type Questions, type AskedStore } from "./asked-store.js";

export type SendOutcome = "sent" | Extract<AskFailure, "undelivered" | "unknown">;
export type Send = (question: AskedQuestion) => Promise<SendOutcome>;

/** Why nothing was typed at all. */
export type AnswerRefusal = Exclude<AskFailure, SendOutcome>;

/** The question as the user saw it when they answered. */
export type SeenQuestion = Pick<AskedQuestion, "session" | "id" | "attempts">;

export interface AskedQuestions {
  /** Takes the place of the session's last question. */
  ask: (session: string, request: AskRequest) => Promise<AskedQuestion>;
  of: (session: string) => Promise<AskedQuestion | null>;
  all: () => Promise<AskedQuestion[]>;
  /** Runs `send` if the question still stands as it was seen, and records how it ended. */
  settle: (seen: SeenQuestion, send: Send) => Promise<SendOutcome | AnswerRefusal>;
  /** Drops the question, unanswered, if it still stands as it was seen. */
  putAway: (seen: SeenQuestion) => Promise<AnswerRefusal | null>;
  /** The session was closed: there is nobody left to answer. */
  forget: (session: string) => Promise<void>;
  idle: AskedStore["idle"];
}

// Given before the last answer was tried, it is for a question that looked different: its user has not seen that the last
// may have arrived.
function standing(questions: Questions, { session, id, attempts }: SeenQuestion): AskedQuestion | AnswerRefusal {
  const question = questions.get(session);
  if (question?.id !== id) return "gone";
  return question.status === "sending" || question.attempts !== attempts ? "sending" : question;
}

// The only way to a send.
const claim =
  (seen: SeenQuestion) =>
  (questions: Questions): AskedQuestion | AnswerRefusal => {
    const question = standing(questions, seen);
    if (typeof question !== "string") questions.set(seen.session, { ...question, status: "sending", attempts: seen.attempts + 1 });
    return question;
  };

const drop =
  (seen: SeenQuestion) =>
  (questions: Questions): AnswerRefusal | null => {
    const question = standing(questions, seen);
    if (typeof question === "string") return question;
    questions.delete(seen.session);
    return null;
  };

// Nothing when another question has taken its place meanwhile.
const become =
  ({ session, id }: SeenQuestion, status: AskStatus | "answered") =>
  (questions: Questions): void => {
    const question = questions.get(session);
    if (question?.id !== id) return;
    if (status === "answered") questions.delete(session);
    else questions.set(session, { ...question, status });
  };

// An earlier answer that may have arrived still may, though this one did not.
const outcomeAfter = (before: AskStatus, outcome: SendOutcome): SendOutcome => (before === "unknown" && outcome === "undelivered" ? "unknown" : outcome);

export function createAskedQuestions(file: AskedQuestionsFile, now: () => number = Date.now): AskedQuestions {
  const store = createAskedStore(file);
  return {
    async ask(session, request) {
      const question: AskedQuestion = { ...request, id: randomUUID(), session, askedAtMs: now(), status: "open", attempts: 0 };
      await store.change((questions) => questions.set(session, question));
      return question;
    },
    of: async (session) => (await store.current()).get(session) ?? null,
    all: async () => [...(await store.current()).values()],
    // Saved as being sent before a key is typed: a server that stops in between reads back that the answer may have
    // gone, and never offers the question as unanswered.
    async settle(seen, send) {
      const question = await store.change(claim(seen)).catch((): AnswerRefusal => "unsaved");
      if (typeof question === "string") return question;
      const outcome = outcomeAfter(question.status, await send(question).catch((): SendOutcome => "unknown"));
      await store.record(become(seen, outcome === "sent" ? "answered" : outcome));
      return outcome;
    },
    putAway: (seen) => store.change(drop(seen)).catch((): AnswerRefusal => "unsaved"),
    idle: store.idle,
    forget: (session) =>
      store.record((questions) => {
        questions.delete(session);
      }),
  };
}
