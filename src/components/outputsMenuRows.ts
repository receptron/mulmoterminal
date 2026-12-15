// The rows the header's Outputs menu draws (#4052): what a file is, where it sits and how old it is,
// read from the name and the time alone. Pure, so the menu's wording is tested without mounting it.
import type { OutputFile } from "../../common/outputFiles";
import { fileMediaKind, filePreviewKind } from "./filePreviewKind";
import { relativeTime } from "./cellDisplay";

export interface OutputRow {
  path: string;
  name: string;
  folder: string;
  age: string;
  icon: string;
}

const MEDIA_ICON = { video: "movie", audio: "music_note", image: "image", pdf: "picture_as_pdf" } as const;
const PREVIEW_ICON = { html: "web", markdown: "article", svg: "image", table: "table", json: "data_object", gatecrasher: "policy" } as const;
const OTHER_ICON = "draft";

/** The Material Symbol for a file's kind, as the pane will show it. */
export function outputIcon(filePath: string): string {
  const media = fileMediaKind(filePath);
  if (media !== null) return MEDIA_ICON[media];
  const preview = filePreviewKind(filePath);
  return preview === null ? OTHER_ICON : PREVIEW_ICON[preview];
}

/** The last segment of a path written with either separator; the whole string when it has none. */
function lastSegment(filePath: string): string {
  const cut = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
  return cut === -1 ? filePath : filePath.slice(cut + 1);
}

function parentOf(filePath: string): string {
  const cut = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"));
  return cut <= 0 ? "" : filePath.slice(0, cut);
}

export function outputRows(files: readonly OutputFile[], now: number): OutputRow[] {
  return files.map((file) => ({
    path: file.path,
    name: lastSegment(file.path),
    folder: lastSegment(parentOf(file.path)),
    age: relativeTime(file.mtimeMs, now),
    icon: outputIcon(file.path),
  }));
}
