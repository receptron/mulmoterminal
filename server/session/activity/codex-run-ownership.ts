// Whether a codex rollout is the one a scheduled run started, before its turn end is recorded.
//
// A fresh codex session's rollout is attributed by directory and timing (soleFresh in
// codex-session.ts), and the watcher polls until one appears. So a scheduled run that has not sent
// its prompt yet can be handed ANOTHER chat's first rollout in the same directory, and its turn end
// would record the skill as run when it never was. The run knows what it typed, so its result is
// recorded only from a rollout whose first prompt is that text. Anything else records nothing here,
// and the session's teardown files the run as failed.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { isRecord } from "../../../common/isRecord.js";
import { codexUserPrompt } from "../../agents/codex/codex-user-turn.js";
import { sanitizeDraftText } from "../pty/pty-text.js";

const expectedFirstPrompts = new Map<string, string>();

/** Record what a scheduled codex session was started to type, as typed. */
export function expectCodexFirstPrompt(sessionId: string, prompt: string): void {
  expectedFirstPrompts.set(sessionId, sanitizeDraftText(prompt));
}

export function forgetCodexFirstPrompt(sessionId: string): void {
  expectedFirstPrompts.delete(sessionId);
}

export const expectedCodexFirstPrompt = (sessionId: string): string | undefined => expectedFirstPrompts.get(sessionId);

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
  const lines = createInterface({ input: createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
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
    lines.close();
  }
}
