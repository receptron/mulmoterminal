import { InputBlockedError, type SendOptions } from "../../backends/remoteHost/terminalInput.js";
import type { SendOutcome } from "./asked-questions.js";

export interface TypeAnswerDeps {
  /** The chat's sender: it empties an idle input box first, where a draft would be submitted with the answer. */
  sendChat: (session: string, text: string, options: SendOptions) => Promise<unknown>;
  /** The session waits on a dialog, which would take the text for keys. */
  blocked: (session: string) => Promise<boolean>;
  /** The agent's terminal as it is attached now, or null when there is none to type into. Never a shell, which would
   *  run the answer. */
  recipient: (session: string) => object | null;
}

/** Types the user's answer into the session that asked. Only what is known not to have been typed is `undelivered`. */
export async function typeAnswer(deps: TypeAnswerDeps, session: string, text: string): Promise<SendOutcome> {
  const recipient = deps.recipient(session);
  if (recipient === null) return "undelivered";
  // Asked right before each write, so neither reaches a terminal that has taken this one's place.
  const blocked = async (): Promise<boolean> => (await deps.blocked(session)) || deps.recipient(session) !== recipient;
  try {
    await deps.sendChat(session, text, { blocked, multiline: true });
    return "sent";
  } catch (err) {
    return err instanceof InputBlockedError && !err.afterPaste ? "undelivered" : "unknown";
  }
}
