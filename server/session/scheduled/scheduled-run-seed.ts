// The first prompt a scheduled run sends, and how its conversation is recognised by it. A scheduled
// run's agent mints its own conversation id, so the run is told its own conversation from another's
// by this text, which carries the session's own id: two windows of one scheduled skill would
// otherwise send the same words.
import { sanitizeDraftText } from "../pty/pty-text.js";

/** The prompt a scheduled session sends: its message, marked with the session's own id. */
export const scheduledRunSeed = (message: string, sessionId: string): string => `${message} (scheduled run ${sessionId})`;

/** A conversation's first prompt is the seed, compared as typed: whitespace folded on both sides. */
export const startsWithSeed = (seed: string, firstPrompt: string | null): boolean =>
  firstPrompt !== null && sanitizeDraftText(firstPrompt) === sanitizeDraftText(seed);
