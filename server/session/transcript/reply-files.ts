// The files a reply names that are there to open (#4033): each candidate resolved against a base —
// absolute as written, `~/` from home, anything else from `cwd` — and kept only when it is a regular
// file now. Only a name of a local shape is asked about (`isLocalName`), and none that resolves to a
// network path or, on Windows, a device (the file API's own rule): the reply chose it, and nobody has clicked yet. What the filesystem itself redirects —
// a symlink to a share — it follows, as every other read in the app does.
// Disk access is injected so the rule is tested without one.
import path from "node:path";
import { isNetworkPath, replyFileCandidates } from "../../../common/replyFiles.js";
import { namesAWindowsDevice } from "../../files/pathContainment.js";

/** A strip is something to glance at, not a listing: a reply naming more than this is cut short. */
export const MAX_REPLY_FILES = 20;
/** How many named paths are looked up at all; a reply quoting a whole listing is not checked line by line. */
export const MAX_CANDIDATES = 200;

export interface ReplyFilesDeps {
  home: string;
  isFile: (absPath: string) => Promise<boolean>;
  windowsPaths: boolean;
}

// On POSIX a backslash is part of a name, so only `~/` names the home there.
const HOME_PREFIX = { posix: /^~\//, win32: /^~[\\/]/ };

function resolveCandidate(candidate: string, cwd: string, deps: ReplyFilesDeps): string {
  const join = deps.windowsPaths ? path.win32 : path.posix;
  if (HOME_PREFIX[deps.windowsPaths ? "win32" : "posix"].test(candidate)) return join.join(deps.home, candidate.slice(2));
  return join.resolve(cwd, candidate);
}

// The pane names a file under the cell by its path from there, and reads a leading `~/` as home: a file in
// a folder literally named `~` would be checked here and opened there as a different one.
const TILDE_FOLDER = /[\\/]~[\\/]/;

export async function replyFiles(reply: string | null, cwd: string, deps: ReplyFilesDeps): Promise<string[]> {
  // The pane reads a backslash as a separator, so under a POSIX folder whose name holds one it would
  // name a different file than the one checked here.
  if (!reply || (!deps.windowsPaths && cwd.includes("\\"))) return [];
  const candidates = replyFileCandidates(reply, deps.windowsPaths).slice(0, MAX_CANDIDATES);
  const resolved = [...new Set(candidates.map((candidate) => resolveCandidate(candidate, cwd, deps)))].filter(
    (absPath) => !isNetworkPath(absPath) && !TILDE_FOLDER.test(absPath) && !namesAWindowsDevice(absPath, deps.windowsPaths ? "win32" : "linux"),
  );
  const present = await Promise.all(resolved.map(async (absPath) => ((await deps.isFile(absPath).catch(() => false)) ? absPath : null)));
  return present.filter((absPath): absPath is string => absPath !== null).slice(0, MAX_REPLY_FILES);
}
