// The first prompt a scheduled run sends. It carries the session's own id, since two windows of one
// scheduled skill would otherwise send the same words: codex attributes its rollout by it
// (startsWithSeed), and antigravity's recorder takes only the Stop of the turn that answered it.
import { sanitizeDraftText } from "../pty/pty-text.js";

/** The prompt a scheduled session sends: its message, marked with the session's own id. */
export const scheduledRunSeed = (message: string, sessionId: string): string => `${message} (scheduled run ${sessionId})`;

/** A rollout's first prompt is the seed, compared as typed: whitespace folded on both sides. */
export const startsWithSeed = (seed: string, firstPrompt: string | null): boolean =>
  firstPrompt !== null && sanitizeDraftText(firstPrompt) === sanitizeDraftText(seed);
