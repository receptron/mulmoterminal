// The first prompt in an agent's JSONL log, read line by line and stopped there, so a long log is
// not read whole. Each agent says which record is a prompt and what its text is.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { isRecord } from "../../../common/isRecord.js";

const parseRecord = (line: string): Record<string, unknown> | null => {
  try {
    const doc: unknown = JSON.parse(line);
    return isRecord(doc) ? doc : null;
  } catch {
    return null;
  }
};

/** The first prompt `promptOf` finds in `file`, or null when there is none yet or the file cannot be read. */
export async function readFirstPrompt(file: string, promptOf: (record: Record<string, unknown>) => string | null): Promise<string | null> {
  const input = createReadStream(file, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      const record = parseRecord(line);
      const prompt = record === null ? null : promptOf(record);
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
