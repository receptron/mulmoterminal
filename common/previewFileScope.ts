// Which channel an open file's changes come on, decided the same way by the pane that subscribes and
// the server that watches and publishes (#4059). The server starts a watcher only for a channel whose
// scope matches the name, so a pane rule wider than the server's is a subscription that never fires.
//
// Besides Markdown and HTML, which have plugin scopes of their own, a `preview` scope covers what the
// right pane shows as other than text: pictures, PDFs, video, sound, and the text kinds it previews
// (an SVG drawn, a CSV as a table, JSON indented).
import { rawContentType } from "./rawContentType.js";
import { HTML_FILE_SCOPE, MARKDOWN_FILE_SCOPE } from "./fileChannel.js";
import { HTML_FILE_NAME } from "./filesPage.js";

export const PREVIEW_FILE_SCOPE = "preview";

/** Every name the editor reads as Markdown (`cmEditor`'s list), so the pane's Markdown is the server's. */
export const MARKDOWN_FILE_NAME = /\.(md|markdown|mdx)$/i;

const PREVIEWED_TEXT = /\.(svg|csv|tsv|json)$/i;
const PREVIEWED_TYPE = /^(image|video|audio)\//;

export function isLivePreviewFile(posixPath: string): boolean {
  if (PREVIEWED_TEXT.test(posixPath)) return true;
  const type = rawContentType(posixPath);
  return type === "application/pdf" || PREVIEWED_TYPE.test(type);
}

/** The scope an open file's changes are announced under, or null for one nothing watches. */
export function liveFileScope(posixPath: string): string | null {
  if (MARKDOWN_FILE_NAME.test(posixPath)) return MARKDOWN_FILE_SCOPE;
  if (HTML_FILE_NAME.test(posixPath)) return HTML_FILE_SCOPE;
  return isLivePreviewFile(posixPath) ? PREVIEW_FILE_SCOPE : null;
}
