// When the chat view's sender may empty a session's input box before typing (#3610), pure.
//
// The host's "idle" is the last thing it was told: the previous turn finished. A chat send does not
// change that until the new turn's first hook arrives, so a second send in that gap would be
// cleared for too — and by then the first message's turn is running, where the same Ctrl-C
// interrupts it. So a send uses up the idle state, and it is given back only when the session's
// newest prompt is no longer the one it was when that send went out: the prompt hook for it has
// arrived, the turn is under way, and "idle" will next be true because THAT turn ended.
//
// Two identical messages in a row never differ, so the second is not cleared for. That errs toward
// leaving a draft in the box, which loses nothing, and never toward interrupting a turn.

import { PASTE_START } from "../backends/remoteHost/terminalInput.js";

export interface ChatClearDeps {
  /** The host knows this session is sitting idle after a finished turn. */
  idle: (sessionId: string) => boolean;
  /** The newest prompt the session has reported, as the prompt hook records it. */
  lastPrompt: (sessionId: string) => string | undefined;
}

export function createChatClearGate(deps: ChatClearDeps): { mayClear: (sessionId: string) => boolean; sent: (sessionId: string) => void } {
  // session -> the newest prompt at the time a chat send went out for it
  const promptWhenSent = new Map<string, string | undefined>();
  return {
    mayClear: (sessionId) => {
      if (!deps.idle(sessionId)) return false;
      return !(promptWhenSent.has(sessionId) && promptWhenSent.get(sessionId) === deps.lastPrompt(sessionId));
    },
    sent: (sessionId) => {
      promptWhenSent.set(sessionId, deps.lastPrompt(sessionId));
    },
  };
}

/** `write`, noting every paste it makes with the gate. The paste is the moment a send exists, and it
 *  is noted inside the session's queue, so the next send in line sees it however the two requests'
 *  continuations interleave. For every sender that shares the queue, not only the chat's: a turn
 *  started by any of them is one a Ctrl-C would interrupt. */
export const notingPastes =
  (write: (sessionId: string, chunk: string) => boolean, gate: { sent: (sessionId: string) => void }) =>
  (sessionId: string, chunk: string): boolean => {
    const written = write(sessionId, chunk);
    if (written && chunk.includes(PASTE_START)) gate.sent(sessionId);
    return written;
  };
