// What a link in the conversation pane names when it names a file (#4033 step 3): an agent's reply
// links its results as `[clip.mp4](out/clip.mp4)` or `[a.ts:12](/repo/src/a.ts:12)`.
// Pure: the href as written in, the path as a terminal would print it out, so the same opener that
// takes a clicked terminal path takes this one. A URL, an anchor or another host is null — a real
// web link stays a link. The destination rule is the reply strip's, including its refusal of a
// network name (`//host/…`), which the browser would otherwise have followed as a web link.
import { destinationPath, isNetworkPath } from "../../common/replyFiles";
import { locationAfterPath, type FileLocation } from "../../common/filePathLocation";

export interface ConversationFileLink {
  path: string;
  location: FileLocation | undefined;
}

const DIGITS = /^\d+$/;

// `:12` or `:12:5` closing the path, as compilers and agents print a place in a file. A final pair
// of numbers is ONE candidate: when it is not a place (`:0:5`), the column must not be re-read as a
// line, so the whole destination stays the path — as the terminal's own matcher leaves it.
function trailingLocation(destination: string): { at: number; location: FileLocation } | null {
  const last = destination.lastIndexOf(":");
  const before = last > 0 ? destination.lastIndexOf(":", last - 1) : -1;
  const numericPair = before >= 0 && DIGITS.test(destination.slice(before + 1, last)) && DIGITS.test(destination.slice(last + 1));
  const at = numericPair ? before : last;
  const parsed = at >= 0 ? locationAfterPath(destination.slice(at)) : null;
  return parsed !== null && parsed.length === destination.length - at ? { at, location: parsed.location } : null;
}

export function conversationFileLink(href: string): ConversationFileLink | null {
  // Drive letters after `file:///` are read as Windows ones: a POSIX path starting `/C:/` is not one
  // anyone writes.
  const destination = destinationPath(href, true);
  if (destination === null || isNetworkPath(destination)) return null;
  const trailing = trailingLocation(destination);
  const path = trailing === null ? destination : destination.slice(0, trailing.at);
  return path === "" ? null : { path, location: trailing?.location };
}
