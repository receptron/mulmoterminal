// The questions agents have put to the user (#4229), one per session, and what became of each answer. The one
// owner of that state: the routes and the Overview only ask it.
import { randomUUID } from "node:crypto";
import type { AskedQuestion, AskFailure, AskRequest, AskStatus } from "../../../common/askUser.js";
import { createAskedStore, type AskedQuestionsFile, type Questions } from "./asked-store.js";

export type SendOutcome = "sent" | Extract<AskFailure, "undelivered" | "unknown">;
export type Send = (question: AskedQuestion) => Promise<SendOutcome>;

/** Why nothing was typed at all. */
export type AnswerRefusal = Exclude<AskFailure, SendOutcome>;

export interface AskedQuestions {
  /** Takes the place of the session's last question. */
  ask: (session: string, request: AskRequest) => Promise<AskedQuestion>;
  of: (session: string) => Promise<AskedQuestion | null>;
  all: () => Promise<AskedQuestion[]>;
  /** Runs `send` for the question if it is still open, and records how it ended. */
  settle: (session: string, id: string, send: Send) => Promise<SendOutcome | AnswerRefusal>;
}

// Nothing when another question has taken its place meanwhile.
const become =
  (question: AskedQuestion, status: AskStatus | "answered") =>
  (questions: Questions): void => {
    if (questions.get(question.session)?.id !== question.id) return;
    if (status === "answered") questions.delete(question.session);
    else questions.set(question.session, { ...question, status });
  };

export function createAskedQuestions(
  file: AskedQuestionsFile,
  isClosed: (session: string) => boolean = () => false,
  now: () => number = Date.now,
): AskedQuestions {
  const store = createAskedStore(file, isClosed);
  // Taken in memory at once, so that a second answer finds the first however slow the disk is.
  const sending = new Set<string>();

  // Saved as being sent before a key is typed: a server that stops in between reads back that the answer may have
  // gone, and never offers the question as unanswered.
  async function sendAndRecord(question: AskedQuestion, send: Send): Promise<SendOutcome | AnswerRefusal> {
    try {
      await store.change(become(question, "sending"));
    } catch {
      return "unsaved";
    }
    const outcome = await send(question).catch((): SendOutcome => "unknown");
    await store.record(become(question, outcome === "sent" ? "answered" : outcome));
    return outcome;
  }

  return {
    async ask(session, request) {
      const question: AskedQuestion = { ...request, id: randomUUID(), session, askedAtMs: now(), status: "open" };
      await store.change((questions) => questions.set(session, question));
      return question;
    },
    of: async (session) => (await store.current()).get(session) ?? null,
    all: async () => [...(await store.current()).values()],
    async settle(session, id, send) {
      const question = (await store.current()).get(session);
      if (question?.id !== id) return "gone";
      if (sending.has(id)) return "sending";
      sending.add(id);
      return sendAndRecord(question, send).finally(() => sending.delete(id));
    },
  };
}
