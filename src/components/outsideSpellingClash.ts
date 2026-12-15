// A folder at the root named `~` or `C:` makes an in-root path read like one outside it: `~/a.md` is
// both "a.md in the folder named ~" and "a.md in the home directory" (#4078). The pane cannot tell
// which was meant, so a path spelled this way is not opened at all while such a folder exists.
import type { ListingEntry } from "./filesTreeCache";
import { isOutsidePath } from "./filesOutsidePath";

const CLASHING_HEAD = /^(~|[A-Za-z]:)\//;
// The server expands `~\` to the home directory as well as `~/`, on every platform.
const HOME_BACKSLASH = /^~\\/;

/** The first segment of an outside path that a folder at the root could also be named, or null. */
export function clashableHead(path: string): string | null {
  if (HOME_BACKSLASH.test(path)) return "~";
  if (!isOutsidePath(path)) return null;
  return CLASHING_HEAD.exec(path)?.[1] ?? null;
}

/** The name of the folder at the root that `path` could equally mean, or null when it is unambiguous. */
export function clashingRootFolder(path: string, rootEntries: readonly ListingEntry[]): string | null {
  const head = clashableHead(path);
  if (head === null) return null;
  // `~\a.md` is also a plain name at the root, which the server would read as home's `a.md`.
  const firstSegment = path.split("/")[0];
  const spelledAsName = firstSegment !== head;
  const clash = rootEntries.find((entry) => (entry.dir && entry.name === head) || (spelledAsName && entry.name === firstSegment));
  return clash ? clash.name : null;
}
