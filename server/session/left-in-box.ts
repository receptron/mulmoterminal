// Text the host typed into a session's input box and did not see submitted (#4264). The next send goes out together
// with it. Whoever sent it was told; what the host sends by itself waits until somebody has been there.
import { promptCounts } from "./registry.js";
import { msSinceUserInput } from "./write-to-session.js";

// Then it is a forgotten draft like any other, which merging loses nothing of. Shorter than a delivery keeps trying.
export const LEFT_TEXT_HOLD_MS = 5 * 60_000;

interface LeftText {
  atMs: number;
  /** The prompts the session had reported by then: one more, and the box has been submitted. */
  prompts: number;
}

const left = new Map<string, LeftText>();
const promptsOf = (sessionId: string): number => promptCounts.get(sessionId) ?? 0;

/** From a paste until its Enter is confirmed, the box holds what the host typed. */
export function noteBox(sessionId: string, holdsText: boolean): void {
  if (holdsText) left.set(sessionId, { atMs: Date.now(), prompts: promptsOf(sessionId) });
  else left.delete(sessionId);
}

/** Whether text the host typed may still be in the box, and nobody has typed there since. */
export function textLeftInBox(sessionId: string, now = Date.now()): boolean {
  const text = left.get(sessionId);
  if (text === undefined) return false;
  const ageMs = now - text.atMs;
  return ageMs < LEFT_TEXT_HOLD_MS && msSinceUserInput(sessionId, now) > ageMs && promptsOf(sessionId) === text.prompts;
}
