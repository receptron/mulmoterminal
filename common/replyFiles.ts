// The files an agent's reply names, as written: the targets of its markdown links and images and every
// path the terminal would link in the rest of its text, in reply order and each once. Pure — whether one
// exists, and where a relative one points, is the caller's to decide against the session's directory.
//
// marked's INLINE lexer finds the links, one line at a time, as the renderer reads a link: a title, an
// escape, a nested bracket. Its block lexer is not used — nested lists and quotes with lazy lines make it
// superlinear (seconds on a few kilobytes) — so a link spanning lines and a reference-style link are not
// read as links; their paths are still read as text. Everything else is read RAW, as the terminal shows
// it, with each link's span blanked: rendered text would turn `pkg/__init__.py` into emphasis. The
// terminal's recognizer is built for a screen row, so a long line reaches it as overlapping windows;
// with the reply capped, no reply costs more than a bounded scan.
import { Lexer } from "marked";
import { isRecord } from "./isRecord.js";
import { findFilePathLinks } from "./filePathLinks.js";

/** How much of a reply is read: a reply longer than this is a dump, and its head is what was said. */
export const MAX_REPLY_CHARS = 64 * 1024;
/** The longest stretch of a line the terminal's recognizer is handed at once. */
export const PROSE_WINDOW_CHARS = 1024;
/** How far ahead a link's text is looked for; one not found there is not blanked. */
const LINK_SEARCH_CHARS = 4096;
const HALF_WINDOW = PROSE_WINDOW_CHARS / 2;

// A scheme names a URL (`https:`, `mailto:`); a lone letter before `:` is a Windows drive.
const URL_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]+:/;
const FILE_URL = /^file:\/\//i;
const LOCALHOST = "localhost";
const DRIVE_AFTER_SLASH = /^\/[A-Za-z]:[\\/]/;
// `//host/x`, `\\host\x`, `\\?\…`: a lookup there leaves the machine.
const NETWORK_PREFIX = /^[\\/]{2}/;
const DRIVE_ROOT = /^[A-Za-z]:[\\/]/;
const SEPARATOR = /[\\/]/;
const LINE_BREAK = /\r\n?/g;
const WHITESPACE = /\s/;

interface Placed {
  offset: number;
  path: string;
}

interface Token {
  type: string;
  href?: string;
  raw?: string;
  tokens?: unknown[];
  items?: unknown[];
}

/** A link as written: its text in the reply and every destination it names (an image in its label too). */
interface WrittenLink {
  raw: string;
  hrefs: string[];
}

function decoded(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** A `file:` URL's path, or null when it names another host. `file:///C:/x` is a drive only on Windows. */
function fileUrlPath(url: string, windowsPaths: boolean): string | null {
  const rest = url.replace(FILE_URL, "");
  const local = rest.toLowerCase().startsWith(`${LOCALHOST}/`) ? rest.slice(LOCALHOST.length) : rest;
  if (!local.startsWith("/")) return null;
  return windowsPaths && DRIVE_AFTER_SLASH.test(local) ? local.slice(1) : local;
}

/** A markdown link destination as a path, or null when it names no local file: a URL, an anchor,
 *  another host. The query and fragment go before decoding, so `a%23b.md` keeps its `#`. */
export function destinationPath(destination: string, windowsPaths = false): string | null {
  const isFileUrl = FILE_URL.test(destination);
  if (destination.startsWith("#") || (!isFileUrl && URL_SCHEME.test(destination))) return null;
  const raw = destination.split(/[?#]/)[0] ?? "";
  const local = isFileUrl ? fileUrlPath(raw, windowsPaths) : raw;
  return local ? decoded(local) || null : null;
}

/** The names that are looked up at all — everything else is refused, so a form nobody listed is never
 *  asked about. POSIX: a relative name or one under `/` (not `//`), with no backslash, which the pane
 *  would read as a separator and open a different file. Windows: a relative name or one under a drive
 *  letter, with no other `:` (a stream or a drive-relative name). Device names are the caller's, on the
 *  resolved path, by the file API's own rule. */
export function isLocalName(name: string, windowsPaths: boolean): boolean {
  if (!windowsPaths) return !name.includes("\\") && !NETWORK_PREFIX.test(name);
  const rest = DRIVE_ROOT.test(name) ? name.slice(3) : name;
  return !SEPARATOR.test(rest[0] ?? "") && !rest.includes(":");
}

const isToken = (value: unknown): value is Token => isRecord(value) && typeof value.type === "string";
const isTarget = (token: Token): boolean => (token.type === "link" || token.type === "image") && typeof token.href === "string";
const childrenOf = (token: Token): Token[] => [...(token.tokens ?? []), ...(token.items ?? [])].filter(isToken);
const hrefsIn = (token: Token): string[] => childrenOf(token).flatMap((child) => [...(isTarget(child) ? [child.href ?? ""] : []), ...hrefsIn(child)]);

/** The reply's links in order, outermost only: an image in a link's label is one of that link's names. */
function writtenLinks(tokens: Token[]): WrittenLink[] {
  return tokens.flatMap((token) =>
    isTarget(token) ? [{ raw: token.raw ?? "", hrefs: [token.href ?? "", ...hrefsIn(token)] }] : writtenLinks(childrenOf(token)),
  );
}

/** A line's links, or none when marked cannot read it (deep nesting overflows its stack). */
function linksOf(line: string): WrittenLink[] {
  try {
    return writtenLinks(Lexer.lexInline(line, { gfm: false }).filter(isToken));
  } catch {
    return [];
  }
}

/** Each link placed where it is written, found in order and only a bounded distance ahead. */
function placeLinks(text: string, links: WrittenLink[]): { offset: number; end: number; hrefs: string[] }[] {
  const cursor = { at: 0 };
  return links.flatMap((link) => {
    const found = link.raw === "" ? -1 : text.slice(cursor.at, cursor.at + LINK_SEARCH_CHARS + link.raw.length).indexOf(link.raw);
    if (found === -1) return [{ offset: cursor.at, end: cursor.at, hrefs: link.hrefs }];
    const offset = cursor.at + found;
    cursor.at = offset + link.raw.length;
    return [{ offset, end: cursor.at, hrefs: link.hrefs }];
  });
}

const firstSpace = (text: string): number => {
  const at = text.search(WHITESPACE);
  return at === -1 ? text.length : at;
};

/** Where windows over a long line start: every half window, moved back to just after a space. */
function windowStarts(line: string): number[] {
  const starts = [0];
  while ((starts.at(-1) ?? 0) + PROSE_WINDOW_CHARS < line.length) {
    const from = starts.at(-1) ?? 0;
    const space = line.lastIndexOf(" ", from + HALF_WINDOW - 1);
    starts.push(space > from ? space + 1 : from + HALF_WINDOW);
  }
  return starts;
}

/** The paths the recognizer finds in one line, read through overlapping windows when it is long. A
 *  path is taken from the window where it starts in the first half, and one overlapping a path already
 *  taken is a piece of it — a name cut where a window begins — so it is dropped, as is one that runs
 *  into a window's end, and one in the word a window had to cut through (it has lost what precedes it:
 *  `https://` before `example.org/a.md`). */
export function linePaths(line: string, windowsPaths: boolean): { start: number; text: string }[] {
  const starts = windowStarts(line);
  const taken: { start: number; text: string }[] = [];
  const reach = { end: 0 };
  starts.forEach((from, index) => {
    const to = Math.min(from + PROSE_WINDOW_CHARS, line.length);
    const ownedUntil = starts[index + 1] ?? line.length;
    const window = line.slice(from, to);
    const cutWordEnd = from > 0 && !WHITESPACE.test(line[from - 1] ?? "") ? from + firstSpace(window) : from;
    findFilePathLinks(window, { windowsPaths }).forEach((link) => {
      const start = from + link.start;
      const end = start + link.text.length;
      if (start >= ownedUntil || start < reach.end || start < cutWordEnd || (end >= to && to < line.length)) return;
      taken.push({ start, text: link.text });
      reach.end = end;
    });
  });
  return taken;
}

/** The text with each placed link's span blanked and offsets kept: a link is read once, as a link. */
function withoutLinks(text: string, placed: { offset: number; end: number }[]): string {
  const pieces: string[] = [];
  const last = placed.reduce((from, link) => {
    pieces.push(text.slice(from, link.offset), " ".repeat(link.end - link.offset));
    return link.end;
  }, 0);
  pieces.push(text.slice(last));
  return pieces.join("");
}

/** One line's names, links and prose, each placed at its offset in the line. */
function lineNames(line: string, windowsPaths: boolean, pathOf: (href: string) => string | null): Placed[] {
  const placed = placeLinks(line, linksOf(line));
  const fromLinks = placed.flatMap((link) => link.hrefs.flatMap((href) => (pathOf(href) === null ? [] : [{ offset: link.offset, path: pathOf(href) ?? "" }])));
  const fromProse = linePaths(withoutLinks(line, placed), windowsPaths).map((link) => ({ offset: link.start, path: link.text }));
  return [...fromLinks, ...fromProse].sort((a, b) => a.offset - b.offset);
}

export function replyFileCandidates(reply: string, windowsPaths = false): string[] {
  const destinations = new Map<string, string | null>();
  const pathOf = (href: string): string | null => {
    if (!destinations.has(href)) destinations.set(href, destinationPath(href, windowsPaths));
    return destinations.get(href) ?? null;
  };
  const lines = reply.slice(0, MAX_REPLY_CHARS).replace(LINE_BREAK, "\n").split("\n");
  const named = lines.flatMap((line) => lineNames(line, windowsPaths, pathOf).map((entry) => entry.path));
  return [...new Set(named)].filter((path) => isLocalName(path, windowsPaths));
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
