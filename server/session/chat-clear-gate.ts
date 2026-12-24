// When the chat view's sender may empty a session's input box before typing (#3610), pure.
//
// The host's "idle" is the last thing it was told: the previous turn finished. A send does not
// change that until the new turn's first hook arrives, so a second send in that gap would be
// cleared for too — and by then the first message's turn is running, where the same Ctrl-C
// interrupts it. So a send uses up the idle state, and it is given back only when the session has
// reported a prompt SINCE that send went out: the turn it started is under way, and "idle" will
// next be true because that turn ended.
//
// Counted, not compared as text. The prompt text the host keeps is the header's, which holds on to
// a meaningful prompt across a short follow-up ("continue") — so two different turns can show the
// same text, and a gate reading it never got its allowance back.

import { PASTE_START } from "../../common/bracketedPaste.js";
import type { WriteOutcome } from "../infra/process/write-outcome.js";

export interface ChatClearDeps {
  /** The host knows this session is sitting idle after a finished turn. */
  idle: (sessionId: string) => boolean;
  /** How many prompts the session has reported submitting (its UserPromptSubmit hooks). */
  promptCount: (sessionId: string) => number;
}

/** `countWhenSent` is the gate's memory — session to the prompt count when a send last went out for
 *  it. Handed in by the host so that it lives beside the count and is dropped with it (registry.ts). */
export function createChatClearGate(
  deps: ChatClearDeps,
  countWhenSent: Map<string, number> = new Map(),
): { mayClear: (sessionId: string) => boolean; sent: (sessionId: string) => void } {
  return {
    mayClear: (sessionId) => {
      if (!deps.idle(sessionId)) return false;
      const sentAt = countWhenSent.get(sessionId);
      return sentAt === undefined || deps.promptCount(sessionId) > sentAt;
    },
    sent: (sessionId) => {
      countWhenSent.set(sessionId, deps.promptCount(sessionId));
    },
  };
}

/** `write`, noting every paste it makes, or may have made, with the gate. The paste is the moment a send exists, and it
 *  is noted inside the session's queue, so the next send in line sees it however the two requests'
 *  continuations interleave. For every sender that shares the queue, not only the chat's: a turn
 *  started by any of them is one a Ctrl-C would interrupt. */
export const notingPastes =
  (write: (sessionId: string, chunk: string) => WriteOutcome, gate: { sent: (sessionId: string) => void }) =>
  (sessionId: string, chunk: string): WriteOutcome => {
    const outcome = write(sessionId, chunk);
    if (outcome !== "refused" && chunk.includes(PASTE_START)) gate.sent(sessionId);
    return outcome;
  };
