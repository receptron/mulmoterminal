// The inline markdown links in a text — `[label](destination "title")` — as spans with their
// destination, for reading the files an agent's reply names (#4033). Pure.
//
// Every reader stops at a newline and at the next `](`, so no character is read by two attempts and a
// reply of any length is scanned in one pass: a destination never contains `](`, and a failed attempt
// resumes from where it stopped instead of re-reading what follows it.

export interface MarkdownLink {
  /** Index of the link's `](`. */
  start: number;
  /** Index just past its closing `)`. */
  end: number;
  destination: string;
}

interface Read {
  value: string;
  next: number;
}

const OPEN = "](";
const SPACE = /[ \t]/;
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/;
const TITLE_CLOSE: Record<string, string> = { '"': '"', "'": "'", "(": ")" };

const stopsAt = (text: string, at: number): boolean => at >= text.length || text[at] === "\n" || text.startsWith(OPEN, at);

function skipSpaces(text: string, from: number): number {
  const scan = { at: from };
  while (SPACE.test(text[scan.at] ?? "")) scan.at++;
  return scan.at;
}

/** `\)` is a `)`; `\o` is two characters, so a Windows separator survives. */
const escapedAt = (text: string, at: number): string | null => (text[at] === "\\" && ASCII_PUNCTUATION.test(text[at + 1] ?? "") ? (text[at + 1] ?? "") : null);

function readAngle(text: string, from: number): Read | null {
  const pieces: string[] = [];
  const scan = { at: from + 1 };
  while (!stopsAt(text, scan.at) && text[scan.at] !== ">") {
    if (text[scan.at] === "<") return null;
    const escaped = escapedAt(text, scan.at);
    pieces.push(escaped ?? text[scan.at] ?? "");
    scan.at += escaped === null ? 1 : 2;
  }
  return text[scan.at] === ">" ? { value: pieces.join(""), next: scan.at + 1 } : null;
}

function readBare(text: string, from: number): Read | null {
  const pieces: string[] = [];
  const scan = { at: from, depth: 0 };
  while (!stopsAt(text, scan.at)) {
    const char = text[scan.at] ?? "";
    if (/\s/.test(char) || (char === ")" && scan.depth === 0)) break;
    const escaped = escapedAt(text, scan.at);
    if (escaped === null && char === "(") scan.depth++;
    if (escaped === null && char === ")") scan.depth--;
    pieces.push(escaped ?? char);
    scan.at += escaped === null ? 1 : 2;
  }
  return scan.depth === 0 ? { value: pieces.join(""), next: scan.at } : null;
}

/** Index just past a `"title"`, `'title'` or `(title)` at `from`, or null when it does not close. */
function titleEnd(text: string, from: number): number | null {
  const close = TITLE_CLOSE[text[from] ?? ""];
  const scan = { at: from + 1 };
  while (!stopsAt(text, scan.at) && text[scan.at] !== close) scan.at += escapedAt(text, scan.at) === null ? 1 : 2;
  return text[scan.at] === close ? scan.at + 1 : null;
}

/** The link whose `](` is at `open`, or where to look for the next one when it is not a link. */
function linkAt(text: string, open: number): MarkdownLink | null {
  const start = skipSpaces(text, open + OPEN.length);
  const read = text[start] === "<" ? readAngle(text, start) : readBare(text, start);
  if (read === null) return null;
  const afterDestination = skipSpaces(text, read.next);
  const titled = afterDestination > read.next && TITLE_CLOSE[text[afterDestination] ?? ""] !== undefined;
  const afterTitle = titled ? titleEnd(text, afterDestination) : afterDestination;
  if (afterTitle === null) return null;
  const close = skipSpaces(text, afterTitle);
  return text[close] === ")" ? { start: open, end: close + 1, destination: read.value } : null;
}

export function markdownLinks(text: string): MarkdownLink[] {
  const links: MarkdownLink[] = [];
  const cursor = { open: text.indexOf(OPEN) };
  while (cursor.open !== -1) {
    const link = linkAt(text, cursor.open);
    if (link !== null) links.push(link);
    cursor.open = text.indexOf(OPEN, link === null ? cursor.open + OPEN.length : link.end);
  }
  return links;
}
