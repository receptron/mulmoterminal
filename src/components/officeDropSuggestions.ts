// What the office chat offers to do with a file just put into the workspace, by the file's kind.
// Keys name i18n entries under `officeDrop.suggest`; each one's request names the saved file.

export const DROP_SUGGESTIONS = {
  spreadsheet: ["chart", "figures", "tidyTable"],
  document: ["summarise", "report", "actions"],
  slides: ["summariseSlides", "newDeck"],
  image: ["describe", "toTable"],
  other: ["askAbout"],
} as const;

export type DropKind = keyof typeof DROP_SUGGESTIONS;
export type DropSuggestion = (typeof DROP_SUGGESTIONS)[DropKind][number];

// A Map, not an object literal: a name ending in ".constructor" must not find Object's own.
const KIND_OF_EXTENSION: ReadonlyMap<string, DropKind> = new Map<string, DropKind>([
  ...(["xlsx", "xls", "csv", "tsv"] as const).map((ext): [string, DropKind] => [ext, "spreadsheet"]),
  ...(["docx", "doc", "pdf", "md", "txt"] as const).map((ext): [string, DropKind] => [ext, "document"]),
  ...(["pptx", "ppt"] as const).map((ext): [string, DropKind] => [ext, "slides"]),
  ...(["png", "jpg", "jpeg", "heic", "webp"] as const).map((ext): [string, DropKind] => [ext, "image"]),
]);

/** A leading dot alone is a hidden file's name, not an extension. */
export function dropKind(fileName: string): DropKind {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) return "other";
  return KIND_OF_EXTENSION.get(fileName.slice(dot + 1).toLowerCase()) ?? "other";
}

export const dropSuggestions = (fileName: string): readonly DropSuggestion[] => DROP_SUGGESTIONS[dropKind(fileName)];

/** Where a chosen request goes: into an empty box as it is, or after what the user already typed —
 *  never over it. */
export function withRequest(draft: string, request: string): string {
  const typed = draft.trimEnd();
  return typed === "" ? request : `${typed}\n\n${request}`;
}
