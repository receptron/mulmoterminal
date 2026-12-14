// The files an agent's reply names, as written: the targets of its markdown links and images and every
// path the terminal would link in its prose, in reply order and each once. Pure — whether one exists,
// and where a relative one points, is the caller's to decide against the session's directory.
//
// The markdown is read by marked's own lexer, as the reply is rendered, so a title, an escape or a link
// spanning lines is what the renderer says it is. GFM is off: a sparse table makes its lexer pad every
// row to the header's width, quadratic in a reply of a few kilobytes, and a table's text reads as prose.
// The terminal's recognizer is built for a screen row, so it is handed short windows; with the reply
// itself capped, no reply costs more than a bounded scan.
import { Lexer } from "marked";
import { isRecord } from "./isRecord.js";
import { findFilePathLinks } from "./filePathLinks.js";

/** How much of a reply is read: a reply longer than this is a dump, and its head is what was said. */
export const MAX_REPLY_CHARS = 64 * 1024;
/** The longest stretch of prose the terminal's recognizer is handed at once, cut at whitespace. */
export const PROSE_WINDOW_CHARS = 512;

// A scheme names a URL (`https:`, `mailto:`); a lone letter before `:` is a Windows drive.
const URL_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]+:/;
const FILE_URL = /^file:\/\//i;
const LOCALHOST = "localhost";
const DRIVE_AFTER_SLASH = /^\/[A-Za-z]:[\\/]/;
// `//host/x`, `\\host\x`, `\\?\…`: a lookup there leaves the machine.
const NETWORK_PREFIX = /^[\\/]{2}/;
const DRIVE_ROOT = /^[A-Za-z]:[\\/]/;
const SEPARATOR = /[\\/]/;
// Windows opens a device for these in any folder and with any extension (`NUL.txt`, `C:\x\con.md`).
const WINDOWS_DEVICE = /^(?:CON|PRN|AUX|NUL|COM[0-9\u00b9\u00b2\u00b3]|LPT[0-9\u00b9\u00b2\u00b3]|CONIN\$|CONOUT\$)$/i;
const isWindowsDevice = (part: string): boolean => WINDOWS_DEVICE.test((part.split(".")[0] ?? "").trimEnd());
const INLINE_CONTAINERS = new Set(["em", "strong", "del"]);
const TEXT_LEAVES = new Set(["text", "escape"]);
const isTarget = (token: Token): boolean => (token.type === "link" || token.type === "image") && typeof token.href === "string";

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
  return local ? decoded(local) || null : null;
}

/** The names that are looked up at all — everything else is refused, so a form nobody listed is never
 *  asked about. POSIX: a relative name or one under `/` (not `//`), with no backslash, which the pane
 *  would read as a separator and open a different file. Windows: a relative name or one under a drive
 *  letter, with no other `:` (a stream or a drive-relative name) and no device name in any part. */
export function isLocalName(name: string, windowsPaths: boolean): boolean {
  if (!windowsPaths) return !name.includes("\\") && !NETWORK_PREFIX.test(name);
  const rest = DRIVE_ROOT.test(name) ? name.slice(3) : name;
  if (SEPARATOR.test(rest[0] ?? "") || rest.includes(":")) return false;
  return !rest.split(SEPARATOR).some(isWindowsDevice);
}

interface Token {
  type: string;
  href?: string;
  text?: string;
  raw?: string;
  tokens?: unknown[];
  items?: unknown[];
}

type Piece = { link: string } | { prose: string };

const isToken = (value: unknown): value is Token => isRecord(value) && typeof value.type === "string";

/** The tokens inside one: inline children and list items. */
const childrenOf = (token: Token): Token[] => [...(token.tokens ?? []), ...(token.items ?? [])].filter(isToken);

/** The links and images inside a link's label: `[![chart](a.png)](report.html)` names both. */
const targetsIn = (token: Token): string[] => childrenOf(token).flatMap((child) => [...(isTarget(child) ? [child.href ?? ""] : []), ...targetsIn(child)]);

/** The reply as links and runs of prose, in order. Text split by an escape or an emphasis is one run
 *  (`a\_b.md`); a block, a link or an image ends one. Code is prose: agents name files in backticks,
 *  which stay, as the terminal's recognizer reads a name with a space between them. */
function pieces(tokens: Token[]): Piece[] {
  const out: Piece[] = [];
  const run: string[] = [];
  const flush = (): void => {
    if (run.length > 0) out.push({ prose: run.splice(0).join("") });
  };
  const visit = (token: Token): void => {
    if (isTarget(token)) {
      flush();
      [token.href ?? "", ...targetsIn(token)].forEach((link) => out.push({ link }));
    } else if (token.type === "codespan") run.push(token.raw ?? "");
    else if (TEXT_LEAVES.has(token.type) && childrenOf(token).length === 0) run.push(token.text ?? "");
    else if (INLINE_CONTAINERS.has(token.type)) childrenOf(token).forEach(visit);
    else {
      flush();
      if (token.type === "code") run.push(token.text ?? "");
      childrenOf(token).forEach(visit);
      flush();
    }
  };
  tokens.forEach(visit);
  flush();
  return out;
}

/** A line cut into windows the recognizer can afford, each ending at whitespace where there is one. */
export function proseWindows(line: string): string[] {
  const windows: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < line.length) {
    const limit = Math.min(cursor.at + PROSE_WINDOW_CHARS, line.length);
    const space = limit === line.length ? -1 : line.lastIndexOf(" ", limit);
    const end = space > cursor.at ? space + 1 : limit;
    windows.push(line.slice(cursor.at, end));
    cursor.at = end;
  }
  return windows;
}

function prosePaths(prose: string, windowsPaths: boolean): string[] {
  return prose
    .split("\n")
    .flatMap(proseWindows)
    .flatMap((window) => findFilePathLinks(window, { windowsPaths }).map((link) => link.text));
}

export function replyFileCandidates(reply: string, windowsPaths = false): string[] {
  const read = pieces(new Lexer({ gfm: false }).lex(reply.slice(0, MAX_REPLY_CHARS)).filter(isToken));
  const named = read.flatMap((piece) => {
    if ("prose" in piece) return prosePaths(piece.prose, windowsPaths);
    const path = destinationPath(piece.link);
    return path === null ? [] : [path];
  });
  return [...new Set(named.filter((path) => isLocalName(path, windowsPaths)))];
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
