// The files an agent's reply names, as written: the targets of its markdown links and every path the
// terminal would link in its prose, in reply order and each once. Pure — whether one exists, and
// where a relative one points, is the caller's to decide against the session's directory.
import { isRecord } from "./isRecord.js";
import { findFilePathLinks } from "./filePathLinks.js";
import { markdownLinks, type MarkdownLink } from "./markdownLinks.js";

// A scheme names a URL (`https:`, `mailto:`); a lone letter before `:` is a Windows drive.
const URL_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]+:/;
const FILE_URL = /^file:\/\//i;
const LOCALHOST = "localhost";
const DRIVE_AFTER_SLASH = /^\/[A-Za-z]:[\\/]/;
// `//host/x`, `\\host\x`, `\\?\…`: a lookup there leaves the machine.
const NETWORK_PREFIX = /^[\\/]{2}/;
const DRIVE_ABSOLUTE = /^[A-Za-z]:[\\/]/;
const LEADING_SEPARATOR = /^[\\/]/;
const POSIX_ABSOLUTE = /^\/(?![\\/])/;

interface Placed {
  offset: number;
  path: string;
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
  return local ? decoded(local) || null : null;
}

/** The names that are looked up at all, as written — everything else is refused, so a form nobody
 *  listed (a network share, a device path, a drive-relative name) is never asked about: a name with no
 *  leading separator (`~/…` among them) and an absolute path of the platform's own shape. */
export function isLocalName(name: string, windowsPaths: boolean): boolean {
  if (windowsPaths) return DRIVE_ABSOLUTE.test(name) || (!LEADING_SEPARATOR.test(name) && !name.includes(":"));
  return POSIX_ABSOLUTE.test(name) || !LEADING_SEPARATOR.test(name);
}

function linkTargets(spans: MarkdownLink[]): Placed[] {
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
    return findFilePathLinks(line, { windowsPaths }).map((link) => ({ offset: lineStart + link.start, path: link.text }));
  });
}

/** The reply with every link's span blanked and offsets kept: a link is read once, as a link. */
function withoutLinks(reply: string, spans: MarkdownLink[]): string {
  const pieces: string[] = [];
  const last = spans.reduce((from, span) => {
    pieces.push(reply.slice(from, span.start), " ".repeat(span.end - span.start));
    return span.end;
  }, 0);
  pieces.push(reply.slice(last));
  return pieces.join("");
}

export function replyFileCandidates(reply: string, windowsPaths = false): string[] {
  const spans = markdownLinks(reply);
  const placed = [...linkTargets(spans), ...prosePaths(withoutLinks(reply, spans), windowsPaths)];
  placed.sort((a, b) => a.offset - b.offset);
  return [...new Set(placed.map((entry) => entry.path).filter((path) => isLocalName(path, windowsPaths)))];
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
