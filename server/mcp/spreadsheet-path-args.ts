// The spreadsheet tool's own paths, both ways across the broker.
//
// The broker tells the agent the ABSOLUTE path of a saved file (narration-artifact-paths.ts), and
// the spreadsheet package accepts only `artifacts/…`, so an agent that passes a reply's path back
// is refused. Only this tool: other tools resolve a relative `path` from the cell's own directory,
// where `artifacts/…` names nothing.
import path from "node:path";
import { TOOL_NAME as SPREADSHEET_TOOL } from "@gui-chat-plugin/spreadsheet/core";
import { isRecord } from "../../common/isRecord.js";
import { workspaceRelativeArtifact } from "../backends/plugins/workspaceRelativeArtifact.js";

// Every argument of the tool that names a file. A spec walks the package's schema and fails when it
// grows one that is not listed here, so a new file field arrives as a red test, not a refusal.
const SHEET_SOURCES = ["csv", "json", "parquet"] as const;
export const SPREADSHEET_FILE_ARGUMENTS = ["path", "xlsx.file", "export[].file", ...SHEET_SOURCES.map((source) => `sheets[].${source}.file`)];

// The root is asked for only when an argument is absolute, as the narration side does: a call that
// names no path must not depend on the artifacts backend being up.
const relativePath = (value: string, root: () => string): string => (path.isAbsolute(value) ? workspaceRelativeArtifact(value, root()) : value);

const withRelativeFile = (entry: unknown, root: () => string): unknown =>
  isRecord(entry) && typeof entry.file === "string" ? { ...entry, file: relativePath(entry.file, root) } : entry;

const withRelativeSources = (sheet: unknown, root: () => string): unknown => {
  if (!isRecord(sheet)) return sheet;
  const rewritten: Record<string, unknown> = { ...sheet };
  SHEET_SOURCES.filter((source) => sheet[source] !== undefined).forEach((source) => {
    rewritten[source] = withRelativeFile(sheet[source], root);
  });
  return rewritten;
};

export function relativizeSpreadsheetPaths(args: unknown, root: () => string): unknown {
  if (!isRecord(args)) return args;
  const rewritten: Record<string, unknown> = { ...args };
  if (typeof args.path === "string") rewritten.path = relativePath(args.path, root);
  if (args.xlsx !== undefined) rewritten.xlsx = withRelativeFile(args.xlsx, root);
  if (Array.isArray(args.export)) rewritten.export = args.export.map((entry: unknown) => withRelativeFile(entry, root));
  if (Array.isArray(args.sheets)) rewritten.sheets = args.sheets.map((sheet: unknown) => withRelativeSources(sheet, root));
  return rewritten;
}

export function toolArgsForDispatch(name: string, args: unknown, root: () => string): unknown {
  return name === SPREADSHEET_TOOL ? relativizeSpreadsheetPaths(args, root) : args;
}

const exportFiles = (args: Record<string, unknown>): string[] =>
  Array.isArray(args.export) ? args.export.flatMap((entry: unknown) => (isRecord(entry) && typeof entry.file === "string" ? [entry.file] : [])) : [];

// The files a spreadsheet call wrote: the saved workbook, the one it edited, and its exports. Only
// these are made absolute in its reply — the reply also quotes calculated cell values, and a cell
// whose text is `artifacts/x.csv` is data, not a file.
export function spreadsheetWrittenPaths(dispatchedArgs: unknown, result: unknown): Set<string> {
  const args = isRecord(dispatchedArgs) ? dispatchedArgs : {};
  const saved = isRecord(result) && isRecord(result.data) && typeof result.data.sheets === "string" ? [result.data.sheets] : [];
  const edited = typeof args.path === "string" ? [args.path] : [];
  return new Set([...saved, ...edited, ...exportFiles(args)]);
}

export function narratedPathsFor(name: string, dispatchedArgs: unknown, result: unknown): Set<string> | null {
  return name === SPREADSHEET_TOOL ? spreadsheetWrittenPaths(dispatchedArgs, result) : null;
}
