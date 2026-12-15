// What a link in the conversation pane names when it names a file (#4033 step 3): an agent's reply
// links its results as `[clip.mp4](out/clip.mp4)`, `[a.ts:12](/repo/src/a.ts:12)` or a `file:` URL.
// Pure: the href as written in, the path as a terminal would print it out, so the same opener that
// takes a clicked terminal path takes this one. A URL, an anchor or another host is null — a real
// web link stays a link.
import { destinationPath } from "../../common/replyFiles";
import { locationAfterPath, type FileLocation } from "../../common/filePathLocation";

export interface ConversationFileLink {
  path: string;
  location: FileLocation | undefined;
}

// `:12` or `:12:5` closing the path, as compilers and agents print a place in a file: tried from
// each of the last two colons, earliest first, and kept only when it runs to the end.
function trailingLocation(destination: string): { at: number; location: FileLocation } | null {
  const last = destination.lastIndexOf(":");
  const before = last > 0 ? destination.lastIndexOf(":", last - 1) : -1;
  const found = [before, last]
    .filter((at) => at >= 0)
    .map((at) => ({ at, parsed: locationAfterPath(destination.slice(at)) }))
    .find(({ at, parsed }) => parsed !== null && parsed.length === destination.length - at);
  return found?.parsed ? { at: found.at, location: found.parsed.location } : null;
}

export function conversationFileLink(href: string): ConversationFileLink | null {
  // Drive letters after `file:///` are read as Windows ones: a POSIX path starting `/C:/` is not one
  // anyone writes.
  const destination = destinationPath(href, true);
  if (destination === null) return null;
  const trailing = trailingLocation(destination);
  const path = trailing === null ? destination : destination.slice(0, trailing.at);
  return path === "" ? null : { path, location: trailing?.location };
}
