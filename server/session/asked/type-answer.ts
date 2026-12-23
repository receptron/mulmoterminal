import { InputBlockedError, type SendOptions } from "../../backends/remoteHost/terminalInput.js";
import type { SendOutcome } from "./asked-questions.js";

export interface TypeAnswerDeps {
  /** The chat's sender: it empties an idle input box first, where a draft would be submitted with the answer. */
  sendChat: (session: string, text: string, options: SendOptions) => Promise<unknown>;
  /** The session waits on a dialog, which would take the text for keys. */
  blocked: (session: string) => Promise<boolean>;
  isLive: (session: string) => boolean;
}

/** Types the user's answer into the session that asked. Only what is known not to have been typed is `undelivered`. */
export async function typeAnswer(deps: TypeAnswerDeps, session: string, text: string): Promise<SendOutcome> {
  if (!deps.isLive(session)) return "undelivered";
  try {
    await deps.sendChat(session, text, { blocked: () => deps.blocked(session), multiline: true });
    return "sent";
  } catch (err) {
    return err instanceof InputBlockedError && !err.afterPaste ? "undelivered" : "unknown";
  }
}
