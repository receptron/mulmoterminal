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
  /** Takes the place of the session's last question. Null, and nothing is kept, once the session has left the `conversation`
   *  that asks. */
  ask: (session: string, request: AskRequest, conversation?: number) => Promise<AskedQuestion | null>;
  /** Only of the conversation the session is in: an answer would reach no other. */
  of: (session: string) => Promise<AskedQuestion | null>;
  all: () => Promise<AskedQuestion[]>;
  /** Every session with a question, whatever conversation it is in. */
  sessions: () => Promise<string[]>;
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
function standing(question: AskedQuestion | null, { id, attempts }: SeenQuestion): AskedQuestion | AnswerRefusal {
  if (question?.id !== id) return "gone";
  return question.status === "sending" || question.attempts !== attempts ? "sending" : question;
}

type Standing = (questions: Questions, seen: SeenQuestion) => AskedQuestion | AnswerRefusal;

// The only way to a send.
const claim =
  (seen: SeenQuestion, standingNow: Standing) =>
  (questions: Questions): AskedQuestion | AnswerRefusal => {
    const question = standingNow(questions, seen);
    if (typeof question !== "string") questions.set(seen.session, { ...question, status: "sending", attempts: seen.attempts + 1 });
    return question;
  };

const drop =
  (seen: SeenQuestion, standingNow: Standing) =>
  (questions: Questions): AnswerRefusal | null => {
    const question = standingNow(questions, seen);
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

export function createAskedQuestions(
  file: AskedQuestionsFile,
  conversationOf: (session: string) => number | undefined = () => undefined,
  now: () => number = Date.now,
): AskedQuestions {
  const store = createAskedStore(file);
  const isHere = ({ session, conversation }: AskedQuestion): boolean => conversation === conversationOf(session);
  const hereOf = (questions: ReadonlyMap<string, AskedQuestion>, session: string): AskedQuestion | null => {
    const question = questions.get(session);
    return question && isHere(question) ? question : null;
  };
  const standingNow: Standing = (questions, seen) => standing(hereOf(questions, seen.session), seen);
  return {
    async ask(session, request, conversation) {
      const question: AskedQuestion = { ...request, id: randomUUID(), session, askedAtMs: now(), status: "open", attempts: 0, conversation };
      return store.change((questions) => {
        if (!isHere(question)) return null;
        questions.set(session, question);
        return question;
      });
    },
    of: async (session) => hereOf(await store.current(), session),
    all: async () => [...(await store.current()).values()].filter(isHere),
    sessions: async () => [...(await store.current()).keys()],
    // Saved as being sent before a key is typed: a server that stops in between reads back that the answer may have
    // gone, and never offers the question as unanswered.
    async settle(seen, send) {
      const question = await store.change(claim(seen, standingNow)).catch((): AnswerRefusal => "unsaved");
      if (typeof question === "string") return question;
      const outcome = outcomeAfter(question.status, await send(question).catch((): SendOutcome => "unknown"));
      await store.record(become(seen, outcome === "sent" ? "answered" : outcome));
      return outcome;
    },
    putAway: (seen) => store.change(drop(seen, standingNow)).catch((): AnswerRefusal => "unsaved"),
    idle: store.idle,
    forget: (session) =>
      store.record((questions) => {
        questions.delete(session);
      }),
  };
}
