// The files an agent's reply names, as written: the targets of its markdown links and every path the
// terminal would link in its prose, in reply order and each once. Pure — whether one exists, and
// where a relative one points, is the caller's to decide against the session's directory.
import { isRecord } from "./isRecord.js";
import { findFilePathLinks } from "./filePathLinks.js";

const LINK_OPEN = "](";
// A scheme names a URL (`https:`, `mailto:`); a lone letter before `:` is a Windows drive.
const URL_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]+:/;
const FILE_URL = /^file:\/\//i;
const LOCALHOST = "localhost";
const DRIVE_AFTER_SLASH = /^\/[A-Za-z]:[\\/]/;
// `//host/x`, `\\host\x`, `\\?\…`: a lookup there leaves the machine, so no such name is checked.
const NETWORK_PREFIX = /^[\\/]{2}/;
const WHITESPACE = /\s/;

interface Placed {
  offset: number;
  path: string;
}

interface LinkSpan {
  start: number;
  end: number;
  destination: string;
}

/** The index of `char` after `from`, or -1 when a line ends first: a link does not span lines. */
function onSameLine(text: string, char: string, from: number): number {
  const at = text.indexOf(char, from);
  const newline = text.indexOf("\n", from);
  return at === -1 || (newline !== -1 && newline < at) ? -1 : at;
}

/** Where a bare destination ends: whitespace, or the `)` that leaves its balanced parentheses. */
function bareDestinationEnd(text: string, from: number): number {
  const scan = { at: from, depth: 0 };
  while (scan.at < text.length) {
    const char = text[scan.at] ?? "";
    if (WHITESPACE.test(char) || (char === ")" && scan.depth === 0)) break;
    if (char === "(") scan.depth++;
    if (char === ")") scan.depth--;
    scan.at++;
  }
  return scan.at;
}

/** `<a (b).md>`, or a bare destination; null when an angle bracket never closes. */
function readDestination(text: string, from: number): { destination: string; next: number } | null {
  if (text[from] !== "<") {
    const end = bareDestinationEnd(text, from);
    return { destination: text.slice(from, end), next: end };
  }
  const close = onSameLine(text, ">", from + 1);
  return close === -1 ? null : { destination: text.slice(from + 1, close), next: close + 1 };
}

/** The markdown link whose `](` is at `open`, through its closing `)`; null when it never closes. */
function linkSpanAt(text: string, open: number): LinkSpan | null {
  const read = readDestination(text, open + LINK_OPEN.length);
  if (read === null) return null;
  const close = onSameLine(text, ")", read.next);
  return close === -1 ? null : { start: open, end: close + 1, destination: read.destination };
}

// A loop rather than recursion: a reply can hold thousands of `](`, and each would be a stack frame.
function linkSpans(text: string): LinkSpan[] {
  const spans: LinkSpan[] = [];
  const cursor = { open: text.indexOf(LINK_OPEN) };
  while (cursor.open !== -1) {
    const span = linkSpanAt(text, cursor.open);
    if (span !== null) spans.push(span);
    cursor.open = text.indexOf(LINK_OPEN, span === null ? cursor.open + LINK_OPEN.length : span.end);
  }
  return spans;
}

function decoded(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** A `file:` URL's path, or null when it names another host. */
function fileUrlPath(url: string): string | null {
  const rest = url.replace(FILE_URL, "");
  const local = rest.toLowerCase().startsWith(`${LOCALHOST}/`) ? rest.slice(LOCALHOST.length) : rest;
  if (!local.startsWith("/")) return null;
  return DRIVE_AFTER_SLASH.test(local) ? local.slice(1) : local;
}

/** A markdown link destination as a path, or null when it names no local file: a URL, an anchor,
 *  another host. The query and fragment go before decoding, so `a%23b.md` keeps its `#`. */
export function destinationPath(destination: string): string | null {
  const isFileUrl = FILE_URL.test(destination);
  if (destination.startsWith("#") || (!isFileUrl && URL_SCHEME.test(destination))) return null;
  const raw = destination.split(/[?#]/)[0] ?? "";
  const local = isFileUrl ? fileUrlPath(raw) : raw;
  if (!local || NETWORK_PREFIX.test(local)) return null;
  return decoded(local) || null;
}

function linkTargets(spans: LinkSpan[]): Placed[] {
  return spans.flatMap((span) => {
    const path = destinationPath(span.destination);
    return path === null ? [] : [{ offset: span.start, path }];
  });
}

function prosePaths(prose: string, windowsPaths: boolean): Placed[] {
  const cursor = { lineStart: 0 };
  return prose.split("\n").flatMap((line) => {
    const lineStart = cursor.lineStart;
    cursor.lineStart += line.length + 1;
    // No network filter here: the terminal's recognizer already refuses `//host` and `\\host` names.
    return findFilePathLinks(line, { windowsPaths }).map((link) => ({ offset: lineStart + link.start, path: link.text }));
  });
}

/** The reply with every link's span blanked and offsets kept: a link is read once, as a link. */
function withoutLinks(reply: string, spans: LinkSpan[]): string {
  const pieces: string[] = [];
  const last = spans.reduce((from, span) => {
    pieces.push(reply.slice(from, span.start), " ".repeat(span.end - span.start));
    return span.end;
  }, 0);
  pieces.push(reply.slice(last));
  return pieces.join("");
}

export function replyFileCandidates(reply: string, windowsPaths = false): string[] {
  const spans = linkSpans(reply);
  const placed = [...linkTargets(spans), ...prosePaths(withoutLinks(reply, spans), windowsPaths)];
  placed.sort((a, b) => a.offset - b.offset);
  return [...new Set(placed.map((entry) => entry.path))];
}

/** Whether a resolved name would be looked up across the network (a UNC or `//host` path). */
export const isNetworkPath = (absPath: string): boolean => NETWORK_PREFIX.test(absPath);

/** What `/api/transcript/last-turn-files` answers. */
export interface ReplyFilesResponse {
  files: string[];
}

/** The files out of an answer, dropping anything that is not a string. */
export const replyFilesOf = (data: unknown): string[] =>
  isRecord(data) && Array.isArray(data.files) ? data.files.filter((file): file is string => typeof file === "string") : [];
