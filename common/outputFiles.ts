// The header's Outputs menu (#4052): which files in a project's declared result folders it offers,
// and in what order. Pure: entries in, the menu's list out.
import { isRecord } from "./isRecord.js";

/** One file the menu offers. `path` is ABSOLUTE — the folders may sit anywhere, so a relative answer
 *  would need a base the browser cannot know. */
export interface OutputFile {
  path: string;
  mtimeMs: number;
}

/** What `/api/outputs` answers. `declared` is whether the directory names any output folder, existing
 *  or not yet, so the menu can say "nothing yet" rather than vanish before the first render. */
export interface OutputsAnswer {
  cwd: string;
  declared: boolean;
  files: OutputFile[];
}

/** A menu, not a file browser: the newest few are what someone checking a render wants. */
export const MAX_OUTPUT_FILES = 30;

/** A dotfile is a tool's bookkeeping (`.DS_Store`, a partial download), never a result. */
export const isOutputName = (name: string): boolean => name !== "" && !name.startsWith(".");

/** Newest first; equal times by path in code-unit order, so the answer does not depend on the order
 *  the disk listed the folders in. Each path once. */
export function newestOutputs(files: readonly OutputFile[], max: number = MAX_OUTPUT_FILES): OutputFile[] {
  const unique = [...new Map(files.map((file) => [file.path, file])).values()];
  unique.sort(byNewest);
  return unique.slice(0, Math.max(0, max));
}

function byNewest(a: OutputFile, b: OutputFile): number {
  if (a.mtimeMs !== b.mtimeMs) return b.mtimeMs - a.mtimeMs;
  if (a.path === b.path) return 0;
  return a.path < b.path ? -1 : 1;
}

/** Whether a file newer than any seen when the menu was last opened has appeared since. Nothing seen
 *  yet means nothing is new: the first read is the baseline, not a notification. */
export function hasUnseenOutput(files: readonly OutputFile[], seenMs: number | null): boolean {
  if (seenMs === null) return false;
  return files.some((file) => file.mtimeMs > seenMs);
}

/** The newest time in a list, or null for an empty one. */
export const newestTime = (files: readonly OutputFile[]): number | null => (files.length === 0 ? null : Math.max(...files.map((file) => file.mtimeMs)));

/** An `/api/outputs` body as an answer, or null when it is not one — a truncated body reads as `{}`,
 *  and taking that as "declared nothing, no files" would set the seen baseline from nothing. */
export function outputsAnswerOf(body: unknown): { declared: boolean; files: OutputFile[] } | null {
  if (!isRecord(body) || typeof body.declared !== "boolean" || !Array.isArray(body.files)) return null;
  return { declared: body.declared, files: outputFilesOf(body) };
}

/** The files out of an `/api/outputs` body, dropping any entry that is not one. */
export function outputFilesOf(body: unknown): OutputFile[] {
  if (!isRecord(body) || !Array.isArray(body.files)) return [];
  return body.files.flatMap((entry: unknown) =>
    isRecord(entry) && typeof entry.path === "string" && typeof entry.mtimeMs === "number" && Number.isFinite(entry.mtimeMs)
      ? [{ path: entry.path, mtimeMs: entry.mtimeMs }]
      : [],
  );
}
