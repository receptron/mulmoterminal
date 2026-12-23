import type { AskedQuestion } from "../../../common/askUser.js";
import { messageOf } from "../../errors.js";
import { sessionConfirmedGone } from "../cell-close-rules.js";

export interface ForgetDeps {
  forget: (session: string) => Promise<void>;
  /** What tmux holds, or null when it does not say. */
  heldSessionIds: () => Promise<readonly string[] | null>;
  /** A terminal is attached to it here: it was started again. */
  isAttached: (session: string) => boolean;
}

export interface QuestionForgetter {
  /** For a session said to be over: its question goes once that is confirmed. Any other keeps it, and the user can put
   *  it away. One dropped by mistake is a decision nobody is asked for. */
  forget: (session: string) => void;
  /** The same for each question whose session is recorded as closed. */
  forgetClosed: (questions: () => Promise<readonly AskedQuestion[]>, isClosed: (session: string) => boolean) => Promise<void>;
  idle: () => Promise<void>;
}

export function createQuestionForgetter(deps: ForgetDeps): QuestionForgetter {
  let last: Promise<void> = Promise.resolve();
  const forgetOnceGone = async (session: string): Promise<void> => {
    try {
      if (sessionConfirmedGone(await deps.heldSessionIds(), session) && !deps.isAttached(session)) await deps.forget(session);
    } catch (err) {
      console.warn(`[asked] could not drop the question of ${session}: ${messageOf(err)}`);
    }
  };
  const forget = (session: string): void => {
    const [before, now] = [last, forgetOnceGone(session)];
    last = before.then(() => now);
  };
  return {
    forget,
    async forgetClosed(questions, isClosed) {
      try {
        (await questions()).filter(({ session }) => isClosed(session)).forEach(({ session }) => forget(session));
      } catch (err) {
        console.warn(`[asked] could not look for the questions of closed sessions: ${messageOf(err)}`);
      }
    },
    idle: () => last,
  };
}
