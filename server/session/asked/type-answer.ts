import { InputBlockedError, NotTypedError, type SendOptions } from "../../backends/remoteHost/terminalInput.js";
import type { SendOutcome } from "./asked-questions.js";

export interface TypeAnswerDeps {
  /** The chat's sender: where it may, it empties the input box first, since a draft there would go with the answer. */
  sendChat: (session: string, text: string, options: SendOptions) => Promise<unknown>;
  /** Keys would not reach the agent's input box now: a dialog is open or may be, or tmux keeps them. */
  blocked: (session: string) => Promise<boolean>;
  /** The agent's terminal as it is attached and open now, or null when there is none to type into. Never a shell, which would
   *  run the answer. */
  recipient: (session: string) => object | null;
  /** The conversation the agent there is in. */
  conversation: (session: string) => number | undefined;
  /** Resolves once a write made before it would have failed. */
  written: () => Promise<void>;
  /** How often anything has been written there through this server. */
  writes: (session: string) => number;
}

const OWN_PASTE = 1;

/** Types into the agent's terminal as it is attached at this moment, whatever takes its place before the text is ready.
 *  Only what is known not to have been typed is `undelivered`. */
export function typingInto(deps: TypeAnswerDeps, session: string): (text: string) => Promise<SendOutcome> {
  const [recipient, conversation] = [deps.recipient(session), deps.conversation(session)];
  const isStillThere = (): boolean => deps.recipient(session) === recipient && deps.conversation(session) === conversation;
  return async (text) => {
    if (recipient === null) return "undelivered";
    let writesAtPaste: number | null = null;
    // Asked right before the paste and again before the Enter, which would submit whatever was typed in between.
    const blocked = async (): Promise<boolean> => {
      if ((await deps.blocked(session)) || !isStillThere()) return true;
      writesAtPaste ??= deps.writes(session);
      return deps.writes(session) - writesAtPaste > OWN_PASTE;
    };
    try {
      await deps.sendChat(session, text, { blocked, multiline: true });
      await deps.written();
      return isStillThere() ? "sent" : "unknown";
    } catch (err) {
      return err instanceof NotTypedError || (err instanceof InputBlockedError && !err.afterPaste) ? "undelivered" : "unknown";
    }
  };
}
