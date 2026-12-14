// A codex session started to type a known prompt can be attributed its rollout by that prompt
// instead of by timing. A fresh rollout is otherwise taken when it is the only new one in the
// directory (soleFresh in codex-session.ts), and a session that has not typed yet can be handed
// another chat's — whose transcript, resume and pushes it would then carry. The seed carries the
// session's own id, since two windows of one scheduled skill would otherwise type the same words.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { isRecord } from "../../../common/isRecord.js";
import { codexUserPrompt } from "./codex-user-turn.js";
import { sanitizeDraftText } from "../../session/pty/pty-text.js";

/** The prompt a scheduled codex session types: its message, marked with the session's own id. */
export const codexRunSeed = (message: string, sessionId: string): string => `${message} (scheduled run ${sessionId})`;

/** A rollout's first prompt is the seed, compared as typed: whitespace folded on both sides. */
export const startsWithSeed = (seed: string, firstPrompt: string | null): boolean =>
  firstPrompt !== null && sanitizeDraftText(firstPrompt) === sanitizeDraftText(seed);

const parseRecord = (line: string): Record<string, unknown> | null => {
  try {
    const doc: unknown = JSON.parse(line);
    return isRecord(doc) ? doc : null;
  } catch {
    return null;
  }
};

/** The first prompt a person (or MulmoTerminal for them) sent in a rollout, or null when there is
 *  none yet or the file cannot be read. Stops at that line, so a long rollout is not read whole. */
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
