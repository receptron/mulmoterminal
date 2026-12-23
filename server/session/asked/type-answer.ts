import { InputBlockedError, type SendOptions } from "../../backends/remoteHost/terminalInput.js";
import type { SendOutcome } from "./asked-questions.js";

export interface TypeAnswerDeps {
  /** The chat's sender: where it may, it empties the input box first, since a draft there would go with the answer. */
  sendChat: (session: string, text: string, options: SendOptions) => Promise<unknown>;
  /** Keys would not reach the agent's input box now: a dialog is open, or tmux keeps them. */
  blocked: (session: string) => Promise<boolean>;
  /** The agent's terminal as it is attached now, or null when there is none to type into. Never a shell, which would
   *  run the answer. */
  recipient: (session: string) => object | null;
}

/** Types into the agent's terminal as it is attached at this moment, whatever takes its place before the text is ready.
 *  Only what is known not to have been typed is `undelivered`. */
export function typingInto(deps: TypeAnswerDeps, session: string): (text: string) => Promise<SendOutcome> {
  const recipient = deps.recipient(session);
  // Asked right before each write.
  const blocked = async (): Promise<boolean> => (await deps.blocked(session)) || deps.recipient(session) !== recipient;
  return async (text) => {
    if (recipient === null) return "undelivered";
    try {
      await deps.sendChat(session, text, { blocked, multiline: true });
      return "sent";
    } catch (err) {
      return err instanceof InputBlockedError && !err.afterPaste ? "undelivered" : "unknown";
    }
  };
}
