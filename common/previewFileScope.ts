// The files the right pane shows as something other than text and that no plugin scope already
// follows (#4059): pictures, PDFs, video, sound, and the text kinds it previews (an SVG drawn, a
// CSV as a table, JSON indented). The pane subscribes to such a file's channel under this scope
// while it is open, and that subscription is what asks the server to watch it — so a render that
// rewrites the file reaches the open preview in about a second instead of on the next slow check.
// Both sides decide it, so it is here. Markdown and HTML keep the scopes they already have.
import { rawContentType } from "./rawContentType.js";
import { HTML_FILE_SCOPE, MARKDOWN_FILE_SCOPE } from "./fileChannel.js";

export const PREVIEW_FILE_SCOPE = "preview";

const PREVIEWED_TEXT = /\.(svg|csv|tsv|json)$/i;
const PREVIEWED_TYPE = /^(image|video|audio)\//;

export function isLivePreviewFile(posixPath: string): boolean {
  if (PREVIEWED_TEXT.test(posixPath)) return true;
  const type = rawContentType(posixPath);
  return type === "application/pdf" || PREVIEWED_TYPE.test(type);
}

const HTML_NAME = /\.html?$/i;

/** The scope an open file's changes are announced under, or null for one nothing watches.
 *  `isMarkdown` is the pane's own reading of the name, which the markdown scope already follows. */
export function liveFileScope(posixPath: string, isMarkdown: boolean): string | null {
  if (isMarkdown) return MARKDOWN_FILE_SCOPE;
  if (HTML_NAME.test(posixPath)) return HTML_FILE_SCOPE;
  return isLivePreviewFile(posixPath) ? PREVIEW_FILE_SCOPE : null;
}
