// The saved questions, and the one way to change them (#4229): one change at a time, on disk before it counts.
import { isAskedQuestion, type AskedQuestion } from "../../../common/askUser.js";
import { isUnknownArray } from "../../../common/isUnknownArray.js";
import { messageOf } from "../../errors.js";

export interface AskedQuestionsFile {
  /** What was saved, or null when there is nothing. */
  read: () => Promise<unknown>;
  write: (questions: readonly AskedQuestion[]) => Promise<void>;
}

/** By session: each has at most one. */
export type Questions = Map<string, AskedQuestion>;
type Change = (questions: Questions) => void;

export interface AskedStore {
  /** Once every change asked for before is made. */
  current: () => Promise<Questions>;
  /** Rejects, with nothing changed, when it cannot be saved. */
  change: (apply: Change) => Promise<void>;
  /** For what has happened whether or not it can be saved. */
  record: (apply: Change) => Promise<void>;
}

/** The saved questions as a new process finds them: a send that was under way ended unseen, and a session closed
 *  since has nobody to answer. */
export function restoredQuestions(saved: unknown, isClosed: (session: string) => boolean): Questions {
  const questions = isUnknownArray(saved) ? saved.filter(isAskedQuestion).filter(({ session }) => !isClosed(session)) : [];
  return new Map(questions.map((question) => [question.session, question.status === "sending" ? { ...question, status: "unknown" as const } : question]));
}

export function createAskedStore(file: AskedQuestionsFile, isClosed: (session: string) => boolean): AskedStore {
  let questions: Questions = new Map();
  let last: Promise<unknown> = file.read().then(
    (saved) => {
      questions = restoredQuestions(saved, isClosed);
    },
    (err) => console.warn(`[asked] could not read the saved questions: ${messageOf(err)}`),
  );
  const change = (apply: Change): Promise<void> => {
    const done = last.then(async () => {
      const next = new Map(questions);
      apply(next);
      await file.write([...next.values()]);
      questions = next;
    });
    last = done.catch(() => undefined);
    return done;
  };
  return {
    async current() {
      await last;
      return questions;
    },
    change,
    record: (apply) =>
      change(apply).catch((err) => {
        apply(questions);
        console.warn(`[asked] could not save what became of a question: ${messageOf(err)}`);
      }),
  };
}
