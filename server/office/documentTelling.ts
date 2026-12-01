// What a conversation is told about a document, in the words the agent reads. It arrives with the
// user's next message, as context a hook adds, so none of it is a line in the chat.
import type { DocNote, DocRecord } from "./documentRecord.js";

const KIND_WORD: Record<DocRecord["kind"], string> = { document: "document", spreadsheet: "spreadsheet", slides: "slide deck" };

// A hook's context is cut off at 10,000 characters; several documents can share one message.
export const DIFF_MAX_CHARS = 3000;
const DIFF_MAX_LINES = 1500;

/** The text as lines to compare. JSON is laid out first: a spreadsheet is saved as one line. */
export function comparableLines(text: string, file: string): string[] {
  if (!file.endsWith(".json")) return text.split("\n");
  try {
    return JSON.stringify(JSON.parse(text), null, 1).split("\n");
  } catch {
    return text.split("\n");
  }
}

/** `(i, j)` gives how many lines the two texts share from line i of one and line j of the other. */
function commonLengths(before: readonly string[], after: readonly string[]): (i: number, j: number) => number {
  const width = after.length + 1;
  const table = new Uint32Array((before.length + 1) * width);
  const at = (i: number, j: number): number => table[i * width + j] ?? 0;
  for (let i = before.length - 1; i >= 0; i -= 1) {
    for (let j = after.length - 1; j >= 0; j -= 1) {
      table[i * width + j] = before[i] === after[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  return at;
}

/** The lines removed (`-`) and added (`+`), each with the line number it has in its own text. Null
 *  when either text is too long to compare here. */
export function changedLines(before: readonly string[], after: readonly string[]): string[] | null {
  if (before.length > DIFF_MAX_LINES || after.length > DIFF_MAX_LINES) return null;
  const common = commonLengths(before, after);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      i += 1;
      j += 1;
    } else if (i < before.length && (j === after.length || common(i + 1, j) >= common(i, j + 1))) {
      // A removal before the addition that replaces it, which is the order a change is read in.
      out.push(`-${i + 1}: ${before[i] ?? ""}`);
      i += 1;
    } else {
      out.push(`+${j + 1}: ${after[j] ?? ""}`);
      j += 1;
    }
  }
  return out;
}

/** The change between two versions as the agent is shown it, or null when it is better read from
 *  the files: nothing to compare, or too much to put in a message. */
export function changeSummary(before: string | null, after: string | null, file: string): string | null {
  if (before === null || after === null) return null;
  const lines = changedLines(comparableLines(before, file), comparableLines(after, file));
  if (!lines || lines.length === 0) return null;
  const text = lines.join("\n");
  return text.length > DIFF_MAX_CHARS ? null : text;
}

const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

function notesBlock(notes: readonly DocNote[]): string[] {
  if (notes.length === 0) return [];
  return ["Notes kept from earlier conversations about it, newest first:", ...notes.map((note) => `[${day(note.at)}]\n${note.text}`)];
}

const HOW_TO_CHANGE =
  "To change it, edit that file in place, or present it again under the same title. The pane reloads it by itself. Do not start a second document for the same thing.";

export interface TellingInput {
  doc: DocRecord;
  /** The conversation being told, so its own note is not handed back to it. */
  sessionId: string;
  /** Where the version the change is measured from is kept, when it still is. */
  previousFile: string | null;
  /** The change as lines, when it is small enough to show. */
  change: string | null;
}

const named = (doc: DocRecord): string => `the ${KIND_WORD[doc.kind]} "${doc.title}"`;

/** A conversation that has seen nothing of the document yet: one the user opened from it, or the
 *  one a session moved to with it still in the pane. */
export function introduceOpened({ doc, sessionId, previousFile }: TellingInput): string {
  const notes = notesBlock(doc.notes.filter((note) => note.session !== sessionId));
  return [
    `[MulmoOffice] This conversation is about ${named(doc)}, which the user has on screen in the pane beside this chat.`,
    `File: ${doc.file}`,
    "Read the file before answering anything about it.",
    HOW_TO_CHANGE,
    ...notes,
    ...(previousFile ? [`The version before the last change is kept at ${previousFile}, for when the user asks what changed.`] : []),
  ].join("\n");
}

function changeBlock(input: TellingInput): string[] {
  if (input.change) return ["Lines removed (-) and added (+), with their line numbers:", input.change];
  if (input.previousFile) return [`The change is too large to show here. The version before it is kept at ${input.previousFile}: compare the two.`];
  return ["Read the file again before relying on what you remember of it."];
}

/** The user changed it by hand in the pane since this conversation last saw it. */
export function tellUserChanged(input: TellingInput): string {
  return [
    `[MulmoOffice] Since your last turn, the user edited ${named(input.doc)} directly in the pane. Their edit is in the file now: keep it, and build on it.`,
    `File: ${input.doc.file}`,
    ...changeBlock(input),
  ].join("\n");
}

/** It changed, and not by this conversation or by the user in the pane: another conversation did. */
export function tellChangedElsewhere(input: TellingInput): string {
  return [
    `[MulmoOffice] ${named(input.doc)} was changed outside this conversation since you last saw it.`,
    `File: ${input.doc.file}`,
    ...changeBlock(input),
  ].join("\n");
}
