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
  /** Whether the session's rollout is its own, decided once, from the first turn end's file. */
  owned: Promise<boolean> | null;
}

const expectations = new Map<string, Expectation>();

/** The prompt a scheduled codex session types: its message, marked with the session's own id. */
export const codexRunSeed = (message: string, sessionId: string): string => `${message} (scheduled run ${sessionId})`;

/** Record what a scheduled codex session was started to type, as typed. */
export function expectCodexFirstPrompt(sessionId: string, prompt: string): void {
  expectations.set(sessionId, { prompt: sanitizeDraftText(prompt), owned: null });
}

export function forgetCodexFirstPrompt(sessionId: string): void {
  expectations.delete(sessionId);
}

export const expectedCodexFirstPrompt = (sessionId: string): string | undefined => expectations.get(sessionId)?.prompt;

export type TurnEndClaim = { kind: "unexpected" } | { kind: "first" | "later"; owned: Promise<boolean> };

/** Which turn end of a session this is, and whether its rollout is its own. Decided synchronously, so
 *  ends read in one batch cannot race: the first end starts the one ownership read, and every later
 *  end shares its answer. A session with no expectation is "unexpected" and reports as any does. */
export function claimTurnEnd(sessionId: string, rolloutFile: string | undefined): TurnEndClaim {
  const expectation = expectations.get(sessionId);
  if (expectation === undefined) return { kind: "unexpected" };
  if (expectation.owned !== null) return { kind: "later", owned: expectation.owned };
  const { prompt } = expectation;
  expectation.owned = rolloutFile === undefined ? Promise.resolve(false) : readFirstCodexPrompt(rolloutFile).then((first) => ownsRollout(prompt, first));
  return { kind: "first", owned: expectation.owned };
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
