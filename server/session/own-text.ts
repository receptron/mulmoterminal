// Text of the host's own that is, or is about to be, in a session's input box: a line typed now would go out together with it.
import { noteBox, textLeftInBox } from "./left-in-box.js";

/** Until when the first prompt of a session's agent may still be typed. By session, for its agent outlives a terminal. */
const promptDueUntil = new Map<string, number>();

/** An implementer's first prompt is typed once its agent is ready, by a way of its own that waits for no other sender. */
export function isFirstPromptDue(sessionId: string, now = Date.now()): boolean {
  const untilMs = promptDueUntil.get(sessionId);
  return untilMs !== undefined && now < untilMs;
}

/** What the terminal it is typed into is to tell. `sent` comes only once it was pasted and its Enter pressed; a terminal lost
 *  before that leaves it due, and what was pasted in the box. */
export function awaitFirstPrompt(sessionId: string, untilMs: number | undefined, sent: () => void): { onPromptPasted: () => void; onPromptSent: () => void } {
  [...promptDueUntil.keys()].filter((id) => !isFirstPromptDue(id)).forEach((id) => promptDueUntil.delete(id));
  if (untilMs !== undefined) promptDueUntil.set(sessionId, untilMs);
  return {
    onPromptPasted: () => noteBox(sessionId, true),
    onPromptSent: () => {
      promptDueUntil.delete(sessionId);
      noteBox(sessionId, false);
      sent();
    },
  };
}

export const holdsOwnText = (sessionId: string, now = Date.now()): boolean => textLeftInBox(sessionId, now) || isFirstPromptDue(sessionId, now);
