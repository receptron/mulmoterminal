// Whether a codex rollout is the one a scheduled run started, before its turn end is recorded.
//
// A fresh codex session's rollout is attributed by directory and timing (soleFresh in
// codex-session.ts), and the watcher polls until one appears. So a scheduled run that has not sent
// its prompt yet can be handed ANOTHER chat's first rollout in the same directory, and its turn end
// would record the skill as run when it never was. The run knows what it typed, so its result is
// recorded only from a rollout whose first prompt is that text, and the text carries the session's
// own id, since two windows of one skill would otherwise type the same words. Anything else records
// nothing here, and the session's teardown files the run as failed.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { isRecord } from "../../../common/isRecord.js";
import { codexUserPrompt } from "../../agents/codex/codex-user-turn.js";
import { sanitizeDraftText } from "../pty/pty-text.js";

interface Expectation {
  prompt: string;
  /** Set by the first turn end, before its rollout is read: only that end may report. */
  taken: boolean;
}

const expectations = new Map<string, Expectation>();

/** The prompt a scheduled codex session types: its message, marked with the session's own id. */
export const codexRunSeed = (message: string, sessionId: string): string => `${message} (scheduled run ${sessionId})`;

/** Record what a scheduled codex session was started to type, as typed. */
export function expectCodexFirstPrompt(sessionId: string, prompt: string): void {
  expectations.set(sessionId, { prompt: sanitizeDraftText(prompt), taken: false });
}

export function forgetCodexFirstPrompt(sessionId: string): void {
  expectations.delete(sessionId);
}

export const expectedCodexFirstPrompt = (sessionId: string): string | undefined => expectations.get(sessionId)?.prompt;

export type TurnEndClaim = { kind: "unexpected" } | { kind: "first"; prompt: string } | { kind: "later" };

/** Which turn end of a session this is, decided synchronously so ends read in one batch cannot race:
 *  a session with no expectation reports as any session does; of one with an expectation, only the
 *  first end is checked and every later one is ignored. */
export function claimTurnEnd(sessionId: string): TurnEndClaim {
  const expectation = expectations.get(sessionId);
  if (expectation === undefined) return { kind: "unexpected" };
  if (expectation.taken) return { kind: "later" };
  expectation.taken = true;
  return { kind: "first", prompt: expectation.prompt };
}

/** The rollout carries the run's prompt as its first: compared as typed, whitespace folded. */
export const ownsRollout = (expected: string, firstPrompt: string | null): boolean => firstPrompt !== null && sanitizeDraftText(firstPrompt) === expected;

const parseRecord = (line: string): Record<string, unknown> | null => {
  try {
    const doc: unknown = JSON.parse(line);
    return isRecord(doc) ? doc : null;
  } catch {
    return null;
  }
};

/** The first prompt a person (or MulmoTerminal for them) sent in a rollout, or null when there is
 *  none or the file cannot be read. Stops at that line, so a long rollout is not read whole. */
export async function readFirstCodexPrompt(file: string): Promise<string | null> {
  const input = createReadStream(file, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      const record = parseRecord(line);
      const prompt = record === null ? null : codexUserPrompt(record);
      if (prompt !== null) return prompt;
    }
    return null;
  } catch {
    return null;
  } finally {
    // Closing readline leaves a stream stopped before its end open; destroy releases the descriptor.
    lines.close();
    input.destroy();
  }
}
