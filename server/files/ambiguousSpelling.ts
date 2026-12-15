import path from "node:path";
import { expandTilde } from "./pathContainment.js";

/** A browse request's spelling as it arrived: `cwd` and `path` raw, and the root the pane said it is
 *  looking at (`within`), "" for the server's default, null when the pane did not say. */
export interface SpelledRequest {
  cwd: string | null;
  path: string;
  within: string | null;
}

export type EntryKind = "dir" | "file" | null;

/** Where the request's spelling is resolved from, and how to tell what is on disk. */
export interface SpellingContext {
  base: string;
  defaultCwd: string;
  homeDir: string;
  kindOf: (abs: string) => EntryKind;
}

const LEADING_TILDE = /^~(?:[\\/]|$)/;
const DRIVE_HEAD = /^([A-Za-z]:)(?:[\\/]|$)/;

/** The entry at the pane's root that the request's `~` or drive spelling could also mean, or null. */
export function ambiguousRootEntry(request: SpelledRequest, context: SpellingContext): string | null {
  return rebasedClash(request, context) ?? inRootClash(request, context);
}

function headOf(cwd: string | null): string | null {
  if (cwd === null) return null;
  if (LEADING_TILDE.test(cwd)) return "~";
  return DRIVE_HEAD.exec(cwd)?.[1] ?? null;
}

/** A file outside the root, rebased by the pane to `cwd=~/…` or `cwd=C:/…`: ambiguous when the root
 *  the pane is looking at has a folder named like that head, or (POSIX) an entry spelled with
 *  backslashes that the pane folded to this path. */
function rebasedClash(request: SpelledRequest, context: SpellingContext): string | null {
  const head = headOf(request.cwd);
  if (request.within === null || request.cwd === null || head === null) return null;
  const root = request.within === "" ? context.defaultCwd : path.resolve(expandTilde(request.within, context.homeDir));
  if (context.kindOf(path.join(root, head)) === "dir") return head;
  const folded = `${request.cwd}/${request.path}`.split("/").filter(Boolean).join("\\");
  return folded.startsWith("~\\") && context.kindOf(path.join(root, folded)) !== null ? folded : null;
}

/** A path under the root that starts with `~`, which the server would read from the home directory:
 *  ambiguous when the root has a folder named `~`, or an entry spelled exactly like the first segment. */
function inRootClash(request: SpelledRequest, context: SpellingContext): string | null {
  if (!LEADING_TILDE.test(request.path)) return null;
  if (context.kindOf(path.join(context.base, "~")) === "dir") return "~";
  const first = request.path.split("/")[0] ?? "";
  return first !== "~" && context.kindOf(path.join(context.base, first)) !== null ? first : null;
}
