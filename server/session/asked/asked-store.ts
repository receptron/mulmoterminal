// The saved questions, and the one way to change them (#4229): one change at a time, on disk before it counts.
import { isAskedQuestion, type AskedQuestion } from "../../../common/askUser.js";
import { isUnknownArray } from "../../../common/isUnknownArray.js";
import { messageOf } from "../../errors.js";

export interface AskedQuestionsFile {
  /** What was saved, or null when there is nothing. Rejects when that cannot be told now. */
  read: () => Promise<unknown>;
  write: (questions: readonly AskedQuestion[]) => Promise<void>;
}

/** By session: each has at most one. */
export type Questions = Map<string, AskedQuestion>;

export interface AskedStore {
  /** Once every change asked for before is made. */
  current: () => Promise<ReadonlyMap<string, AskedQuestion>>;
  /** Resolves with what `apply` returns. Rejects, with nothing changed, when the change cannot be saved. */
  change: <T>(apply: (questions: Questions) => T) => Promise<T>;
  /** For what has happened whether or not it can be saved. */
  record: (apply: (questions: Questions) => void) => Promise<void>;
  /** Once everything asked for so far is on disk, or has failed to be. */
  idle: () => Promise<void>;
}

/** The saved questions as a new process finds them: a send that was under way ended unseen, and a session closed
 *  since has nobody to answer. */
export function restoredQuestions(saved: unknown, isClosed: (session: string) => boolean): Questions {
  const questions = isUnknownArray(saved) ? saved.filter(isAskedQuestion).filter(({ session }) => !isClosed(session)) : [];
  return new Map(questions.map((question) => [question.session, question.status === "sending" ? { ...question, status: "unknown" as const } : question]));
}

const isSame = (before: Questions, after: Questions): boolean =>
  before.size === after.size && [...after].every(([session, question]) => before.get(session) === question);

export function createAskedStore(file: AskedQuestionsFile, isClosed: (session: string) => boolean): AskedStore {
  let questions: Questions | null = null;
  let last: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(step: () => Promise<T>): Promise<T> => {
    const done = last.then(step);
    last = done.catch(() => undefined);
    return done;
  };
  // Read again after a failure, and nothing is written until it was read: what is on the disk would be lost.
  const loaded = async (): Promise<Questions> => {
    const known = questions ?? restoredQuestions(await file.read(), isClosed);
    questions = known;
    return known;
  };
  return {
    current: () => inOrder(loaded),
    idle: () => last.then(() => undefined),
    change: (apply) =>
      inOrder(async () => {
        const before = await loaded();
        const next = new Map(before);
        const result = apply(next);
        if (!isSame(before, next)) await file.write([...next.values()]);
        questions = next;
        return result;
      }),
    record: (apply) =>
      inOrder(async () => {
        const before = await loaded();
        const next = new Map(before);
        apply(next);
        questions = next;
        if (isSame(before, next)) return;
        await file.write([...next.values()]).catch((err: unknown) => console.warn(`[asked] could not save what became of a question: ${messageOf(err)}`));
      }),
  };
}
