// Detect file-path tokens in a line of terminal text so they can be linkified. Pure —
// no filesystem, no DOM. Returns half-open [start, end) UTF-16 string-index ranges.
//
// A token is a maximal run of path characters (everything except whitespace, quotes,
// ASCII + full-width brackets, `:`, and separating punctuation incl. `、。：；，！？`) that:
//   - is not part of a URL (no leading `//`, not preceded by `:`; URLs are the
//     WebLinksAddon's job),
//   - contains at least one `/`, and
//   - ends in a file extension holding at least one letter — so `hero.gif` / `a.tar.gz`
//     match but a fraction like `1/2.5` does not.
// A trailing `.` (a sentence period clinging to the token) is trimmed off the end.
// A location right after the path (`:42`, `:42:7`, `(12,5)`) joins the link's range and is
// reported beside it, so the click can open the file at that line.
//
// A path holding a space is linked whole only when something encloses it — quotes, backticks or
// brackets (`Read(/Users/me/My Docs/a.md)`) — and the enclosed text reads as one path: anchored
// (`/`, `~/`, `./`, `../`, a drive), ending in an extension, with the space inside a folder name.
//
// With `windowsPaths`, `\` separates too and a one-letter drive (`C:\x\a.md`, `D:/w/b.ts`) stays on
// the token. It is opt-in because on macOS and Linux `\` is an ordinary character in a file name.
//
// Also with `windowsPaths`, a drive path that runs to the end of the line is linked whole even
// unenclosed, spaces and brackets included: `ファイル：D:\資料\2026-11 要望\【様】案内_2.xlsx`.
// Windows folder and file names hold both freely, and a path printed on a line of its own (a list
// item, after a label) has nothing around it to enclose it.

import { locationAfterPath, type FileLocation } from "./filePathLocation.js";

export interface FilePathLink {
  start: number; // inclusive UTF-16 index
  end: number; // exclusive UTF-16 index — past the location when there is one
  text: string; // the path alone; with `windowsPaths`, `/`-separated even where the line printed `\`
  location?: FileLocation;
}

export interface FilePathLinkOptions {
  windowsPaths?: boolean;
}

const PATH_CHARS = "[^\\s\"'`()[\\]{}<>（）「」【】:,;、。：；，！？]+";
const PATH_TOKEN = new RegExp(PATH_CHARS, "g");
/** The run of path characters a text ends with, and the one it starts with. */
export const PATH_RUN_AT_END = new RegExp(`${PATH_CHARS}$`);
export const PATH_RUN_AT_START = new RegExp(`^${PATH_CHARS}`);
// A run never starts mid-word, so the drive is a lone letter: `ab:/x.ts` and `a.ts:12` still split at `:`.
const WINDOWS_PATH_TOKEN = new RegExp(`(?:[A-Za-z]:(?=[\\\\/]))?${PATH_CHARS}`, "g");
// A trailing file extension: a dot then 1-10 alnum at end-of-string.
const TRAILING_EXTENSION = /\.([A-Za-z0-9]{1,10})$/;
const HAS_LETTER = /[A-Za-z]/;
const SLASH_ONLY = /\//;
const SLASH_OR_BACKSLASH = /[\\/]/;

// True when `text` ends in a file extension holding at least one letter — so `hero.gif`
// / `a.tar.gz` qualify but a fraction like `1/2.5` does not.
function endsInFileExtension(text: string): boolean {
  const ext = TRAILING_EXTENSION.exec(text);
  return ext?.[1] !== undefined && HAS_LETTER.test(ext[1]);
}

// A sentence period clinging to the token is not part of the path.
function withoutTrailingPeriods(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === ".") end -= 1;
  return text.slice(0, end);
}

// A leading `\\` on Windows is a UNC share, which nothing that opens a clicked path can address.
function isUrlLike(text: string, before: string | undefined, windowsPaths: boolean): boolean {
  return text.startsWith("//") || (windowsPaths && text.startsWith("\\\\")) || before === ":";
}

const ENCLOSURE_CLOSERS: Record<string, string> = { '"': '"', "'": "'", "`": "`", "(": ")", "（": "）", "「": "」" };
const POSIX_ANCHOR = /^(?:\/(?!\/)|~\/|\.\.?\/)/;
const WINDOWS_ANCHOR = /^(?:\/(?!\/)|~[\\/]|\.\.?[\\/]|[A-Za-z]:[\\/])/;

const toSlashes = (text: string): string => text.replace(/\\/g, "/");

// Where the path ends inside `content` when the rest is a location (`…/a.ts:12`), or the whole of it.
function splitLocation(content: string): { pathLength: number; location?: FileLocation } {
  const lastDot = content.lastIndexOf(".");
  for (let k = lastDot + 1; lastDot !== -1 && k < content.length; k += 1) {
    const located = locationAfterPath(content.slice(k));
    if (located?.length === content.length - k) return { pathLength: k, location: located.location };
  }
  return { pathLength: content.length };
}

// Whether a word ends in an extension once a location after it is set aside: `a.ts:12` names a
// file as surely as `a.ts` does. Without this, `C:\w\a.ts:12 and .claude\e\t.md` read as one path
// running to the end of the line, swallowing the second path.
const wordEndsInFileExtension = (word: string): boolean => endsInFileExtension(word.slice(0, splitLocation(word).pathLength));

// A later word that is a flag or a path of its own makes the text a command line
// (`/bin/bash -lc cat /tmp/a.md`), not one path. A drive starts one only where drives are paths.
const STARTS_ARGUMENT = /^(?:-|\/|~[\\/]|\.\.?[\\/])/;
const STARTS_ARGUMENT_OR_DRIVE = /^(?:-|\/|~[\\/]|\.\.?[\\/]|[A-Za-z]:[\\/])/;

// Whether `words` (the path split at its spaces) read as one path: no word before the last ends in an
// extension (`./a.md and ./b.md`), none after the first starts an argument, and the last holds a
// separator — a space in the FILE name (`/usr/bin/grep foo.md`) cannot be told from a command.
const POSIX_WORDS: [RegExp, RegExp] = [SLASH_ONLY, STARTS_ARGUMENT];
const WINDOWS_WORDS: [RegExp, RegExp] = [SLASH_OR_BACKSLASH, STARTS_ARGUMENT_OR_DRIVE];

function readsAsOnePath(words: string[], separator: RegExp, startsArgument: RegExp): boolean {
  const last = words[words.length - 1] ?? "";
  if (!separator.test(last) || words.slice(0, -1).some(wordEndsInFileExtension)) return false;
  return !words.slice(1).some((word) => startsArgument.test(word));
}

// The enclosed text as one path, or null when it reads as words (`see src/a.ts for details`), as
// several paths, or as a command.
function enclosedPath(content: string, windowsPaths: boolean): { path: string; location?: FileLocation } | null {
  if (!content.includes(" ")) return null;
  if (!(windowsPaths ? WINDOWS_ANCHOR : POSIX_ANCHOR).test(content)) return null;
  const { pathLength, location } = splitLocation(content);
  const path = content.slice(0, pathLength);
  if (!endsInFileExtension(path) || !readsAsOnePath(path.split(" "), ...(windowsPaths ? WINDOWS_WORDS : POSIX_WORDS))) return null;
  const opened = windowsPaths ? toSlashes(path) : path;
  return location ? { path: opened, location } : { path: opened };
}

const OPENER = /["'`(（「]/g;

function enclosedLinkAt(line: string, open: number, windowsPaths: boolean): FilePathLink[] {
  const opener = line[open] ?? "";
  const closer = ENCLOSURE_CLOSERS[opener];
  const close = closer === undefined ? -1 : line.indexOf(closer, open + 1);
  const content = close === -1 ? "" : line.slice(open + 1, close);
  const found = content.includes(opener) ? null : enclosedPath(content, windowsPaths);
  if (!found) return [];
  // A tool line can print the location after the enclosure: `Read(/x/My Docs/a.ts):12`.
  const after = found.location ? null : locationAfterPath(line.slice(close + 1));
  const location = found.location ?? after?.location;
  const end = after ? close + 1 + after.length : close;
  return [{ start: open + 1, end, text: found.path, ...(location ? { location } : {}) }];
}

function findEnclosedFilePaths(line: string, windowsPaths: boolean): FilePathLink[] {
  return [...line.matchAll(OPENER)].flatMap((match) => enclosedLinkAt(line, match.index, windowsPaths));
}

const insideAny = (start: number, spans: FilePathLink[]): boolean => spans.some((span) => start >= span.start && start < span.end);

// A drive standing at the start of a word: not `ab:`, not the `C:` of `file:///C:/`.
const DRIVE_START = /(?<![A-Za-z0-9_\\/])[A-Za-z]:[\\/]/g;
// Punctuation that ends a token ends a path here too, so `C:\a.md;D:\b.md` stays two paths, and so
// does a character no Windows name may hold. Brackets stay: `Program Files (x86)`, `【様】案内.xlsx`.
const ENDS_PATH_AFTER_DRIVE = /["'`:,;、。：；，！？<>|*?\t]/;

// The drive path that runs from `start` to the end of the line, or null when the rest does not read
// as one path. Unlike an enclosed one, the FILE name may hold a space (`2026-11 要望.txt`): what
// rules out a command (`C:\bin\tool.exe a.txt`) is the extension on an earlier word.
function pathToLineEnd(line: string, start: number): FilePathLink | null {
  const content = withoutTrailingPeriods(line.slice(start).trimEnd());
  const { pathLength, location } = splitLocation(content);
  const path = content.slice(0, pathLength);
  const words = path.split(/\s+/);
  if (ENDS_PATH_AFTER_DRIVE.test(path.slice(2))) return null;
  if (!endsInFileExtension(path) || words.slice(0, -1).some(wordEndsInFileExtension)) return null;
  if (words.slice(1).some((word) => STARTS_ARGUMENT_OR_DRIVE.test(word))) return null;
  const end = start + content.length;
  return location ? { start, end, text: toSlashes(path), location } : { start, end, text: toSlashes(path) };
}

function findPathsToLineEnd(line: string, taken: FilePathLink[]): FilePathLink[] {
  for (const match of line.matchAll(DRIVE_START)) {
    if (insideAny(match.index, taken)) continue;
    const found = pathToLineEnd(line, match.index);
    if (found) return [found];
  }
  return [];
}

export function findFilePathLinks(line: string, options: FilePathLinkOptions = {}): FilePathLink[] {
  const windowsPaths = options.windowsPaths === true;
  const enclosed = line.includes(" ") ? findEnclosedFilePaths(line, windowsPaths) : [];
  const toLineEnd = windowsPaths ? findPathsToLineEnd(line, enclosed) : [];
  const whole = [...enclosed, ...toLineEnd];
  const tokens = findPathTokens(line, windowsPaths).filter((link) => !insideAny(link.start, whole));
  return [...whole, ...tokens].sort((a, b) => a.start - b.start);
}

function findPathTokens(line: string, windowsPaths: boolean): FilePathLink[] {
  const separator = windowsPaths ? SLASH_OR_BACKSLASH : SLASH_ONLY;
  const token = windowsPaths ? WINDOWS_PATH_TOKEN : PATH_TOKEN;
  const links: FilePathLink[] = [];
  for (const match of line.matchAll(token)) {
    // No `undefined` guard: matchAll requires a global regex and the spec sets `index` on every
    // match it yields, which is why the type is `number` rather than `number | undefined`.
    const start = match.index;
    const text = withoutTrailingPeriods(match[0]);
    const end = start + text.length;
    if (isUrlLike(text, line[start - 1], windowsPaths) || !separator.test(text) || !endsInFileExtension(text)) continue;
    const path = windowsPaths ? toSlashes(text) : text;
    const located = locationAfterPath(line.slice(end));
    links.push(located ? { start, end: end + located.length, text: path, location: located.location } : { start, end, text: path });
  }
  return links;
}
