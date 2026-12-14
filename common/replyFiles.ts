// The files an agent's reply names, as written: the targets of its markdown links and every path the
// terminal would link in its prose, in reply order and each once. Pure — whether one exists, and
// where a relative one points, is the caller's to decide against the session's directory.
import { findFilePathLinks } from "./filePathLinks.js";

const MARKDOWN_LINK = /\]\(([^)]*)\)/g;
// A scheme names a URL (`https:`, `mailto:`); a lone letter before `:` is a Windows drive.
const URL_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]+:/;
const FILE_SCHEME = /^file:\/\//i;

/** A markdown link target as a path, or null when it names no file: a URL, an in-page anchor. */
function linkTargetPath(target: string): string | null {
  const local = target.replace(FILE_SCHEME, "");
  if (local.startsWith("#") || URL_SCHEME.test(local)) return null;
  const withoutAnchor = local.split("#")[0] ?? "";
  try {
    return decodeURI(withoutAnchor) || null;
  } catch {
    return withoutAnchor || null;
  }
}

/** `](<a b.md> "title")` → `a b.md`; `](a.md "title")` → `a.md`. */
function linkTarget(inside: string): string {
  const trimmed = inside.trim();
  if (!trimmed.startsWith("<")) return trimmed.split(/\s/)[0] ?? "";
  const close = trimmed.indexOf(">");
  return close === -1 ? trimmed.slice(1) : trimmed.slice(1, close);
}

function linkTargets(reply: string): string[] {
  return [...reply.matchAll(MARKDOWN_LINK)].map((match) => linkTargetPath(linkTarget(match[1] ?? ""))).filter((path): path is string => path !== null);
}

function prosePaths(reply: string, windowsPaths: boolean): string[] {
  return reply.split("\n").flatMap((line) => findFilePathLinks(line, { windowsPaths }).map((link) => link.text));
}

export function replyFileCandidates(reply: string, windowsPaths = false): string[] {
  // A link's target is read once, as a target: scanned again as prose, a spaced one would add its tail.
  const prose = reply.replace(MARKDOWN_LINK, "]()");
  return [...new Set([...linkTargets(reply), ...prosePaths(prose, windowsPaths)])];
}
