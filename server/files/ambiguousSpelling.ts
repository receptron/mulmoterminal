import path from "node:path";

/** A browse request's spelling as it arrived: `cwd` and `path` raw, and the root the pane said it is
 *  looking at (`within`), "" for the server's default, null when the pane did not say. */
export interface SpelledRequest {
  cwd: string | null;
  path: string;
  within: string | null;
}

/** What is at a path: `unknown` when it could not be told (no permission, an I/O error), which the
 *  rule takes as possibly an entry rather than as proof there is none. */
export type EntryKind = "dir" | "file" | "unknown" | null;

/** Where the request's spelling is resolved from, and how to tell what is on disk. `rootOf` turns
 *  `within` into the directory the pane is listing, the way the list route resolves a cwd, or null
 *  when that directory cannot be resolved. `backslashNames` is false where `\` separates paths
 *  (Windows), so no name can hold one. */
export interface SpellingContext {
  base: string;
  rootOf: (within: string) => string | null;
  kindOf: (abs: string) => EntryKind;
  backslashNames: boolean;
}

const LEADING_TILDE = /^~(?:[\\/]|$)/;
const DRIVE_HEAD = /^([A-Za-z]:)(?:[\\/]|$)/;

/** The entry at the pane's root that the request's `~` or drive spelling could also mean, or null. */
export function ambiguousRootEntry(request: SpelledRequest, context: SpellingContext): string | null {
  return rebasedClash(request, context) ?? inRootClash(request, context);
}

const mayBeDir = (kind: EntryKind): boolean => kind === "dir" || kind === "unknown";

function headOf(cwd: string | null): string | null {
  if (cwd === null) return null;
  if (LEADING_TILDE.test(cwd)) return "~";
  return DRIVE_HEAD.exec(cwd)?.[1] ?? null;
}

/** A file outside the root, rebased by the pane to `cwd=~/…` or `cwd=C:/…`: ambiguous when the root
 *  the pane is looking at has a folder named like the head, or (POSIX) entries spelled with
 *  backslashes that a producer folded into this path's slashes. */
function rebasedClash(request: SpelledRequest, context: SpellingContext): string | null {
  const head = headOf(request.cwd);
  if (request.within === null || request.cwd === null || head === null) return null;
  const root = context.rootOf(request.within);
  if (root === null || mayBeDir(context.kindOf(path.join(root, head)))) return head;
  if (!context.backslashNames) return null;
  return foldedEntry(`${request.cwd}/${request.path}`.split(/[\\/]/).filter(Boolean), root, context.kindOf);
}

/** The first `a\b\c` spelling of the leading segments that is an entry at `root` — a folder when
 *  segments follow it, anything when it is the whole path — or null. */
function foldedEntry(segments: string[], root: string, kindOf: SpellingContext["kindOf"]): string | null {
  const lengths = segments.map((_segment, index) => index + 1).filter((length) => length > 1);
  const hit = lengths.find((length) => {
    const kind = kindOf(path.join(root, segments.slice(0, length).join("\\")));
    return length === segments.length ? kind !== null : mayBeDir(kind);
  });
  return hit === undefined ? null : segments.slice(0, hit).join("\\");
}

/** A path under the root that is `~` or starts `~/` or `~\`, which the server would read from home:
 *  ambiguous when the root has a folder named `~`, or an entry spelled exactly like the first segment. */
function inRootClash(request: SpelledRequest, context: SpellingContext): string | null {
  if (!LEADING_TILDE.test(request.path)) return null;
  if (mayBeDir(context.kindOf(path.join(context.base, "~")))) return "~";
  const first = request.path.split("/")[0] ?? "";
  return context.backslashNames && first !== "~" && context.kindOf(path.join(context.base, first)) !== null ? first : null;
}
