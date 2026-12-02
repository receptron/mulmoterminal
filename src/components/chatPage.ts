// The chat view's pure readers: a page of the transcript off the wire (and one turn of it, which the
// transcript pane reads too), and what a person typed.
// Out of ChatView.vue so they can be read, and tested, without the component around them.
import type { TranscriptRow, TranscriptTurn, TranscriptView } from "../../common/transcriptView";
import { isRecord } from "../../common/isRecord";
import { isUnknownArray } from "../../common/isUnknownArray";

const isRow = (value: unknown): value is TranscriptRow =>
  isRecord(value) &&
  typeof value.text === "string" &&
  (value.kind === "user" || value.kind === "assistant" || value.kind === "tool" || value.kind === "unknown");

// A turn with no readable row is dropped rather than rendered as an empty block. `at` is normalised
// instead: a turn is worth more than its clock, which is the same call the server makes.
export const readTurn = (value: unknown): TranscriptTurn | null => {
  if (!isRecord(value) || !isUnknownArray(value.rows)) return null;
  const rows = value.rows.filter(isRow);
  return rows.length === 0 ? null : { at: typeof value.at === "string" ? value.at : null, rows };
};

const STATUSES: readonly string[] = ["ok", "none", "cleared", "too-large", "not-supported"];
const isStatus = (value: unknown): value is TranscriptView["status"] => typeof value === "string" && STATUSES.includes(value);

/** A page, or null when the answer could not be read. The STATUS is kept beside the turns:
 *  "nothing said yet", "too large to read" and "this agent's log cannot be read here" all arrive
 *  with no turns, and are three different things to tell someone looking at an empty chat. */
export interface ChatPage {
  status: TranscriptView["status"];
  turns: TranscriptTurn[];
  /** Asks for the page before this one, handed back as it came; null at the head of what can be read. */
  older: string | null;
}
export const readPage = (body: unknown): ChatPage | null => {
  if (!isRecord(body) || !isRecord(body.view) || !isStatus(body.view.status)) return null;
  const turns = isUnknownArray(body.view.turns) ? body.view.turns.flatMap((turn) => readTurn(turn) ?? []) : [];
  return { status: body.view.status, turns, older: typeof body.older === "string" ? body.older : null };
};

// Control bytes never reach the PTY from here: a multi-line message travels as a bracketed paste,
// and an escape inside it would close the paste early and turn the rest into keystrokes. A newline
// and a tab are the two a person means when they type one.
const isTypedChar = (char: string): boolean => {
  const code = char.charCodeAt(0);
  return char === "\n" || char === "\t" || (code >= 32 && code !== 127);
};
export const typedOnly = (text: string): string => [...text].filter(isTypedChar).join("");
