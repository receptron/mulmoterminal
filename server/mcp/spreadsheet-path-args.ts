// The spreadsheet tool's own path arguments, turned back into the form the package reads.
//
// The broker tells the agent the ABSOLUTE path of a saved file (narration-artifact-paths.ts), and
// the spreadsheet package accepts only `artifacts/…`, so an agent that passes a reply's path back
// to edit that workbook is refused. Only this tool: other tools resolve a relative `path` from the
// cell's own directory, where `artifacts/…` names nothing.
import path from "node:path";
import { TOOL_NAME as SPREADSHEET_TOOL } from "@gui-chat-plugin/spreadsheet/core";
import { isRecord } from "../../common/isRecord.js";
import { workspaceRelativeArtifact } from "../backends/plugins/workspaceRelativeArtifact.js";

// The root is asked for only when an argument is absolute, as the narration side does: a call that
// names no path must not depend on the artifacts backend being up.
const relativePath = (value: string, root: () => string): string => (path.isAbsolute(value) ? workspaceRelativeArtifact(value, root()) : value);

const relativeFile = (entry: unknown, root: () => string): unknown =>
  isRecord(entry) && typeof entry.file === "string" ? { ...entry, file: relativePath(entry.file, root) } : entry;

export function relativizeSpreadsheetPaths(args: unknown, root: () => string): unknown {
  if (!isRecord(args)) return args;
  const rewritten: Record<string, unknown> = { ...args };
  if (typeof args.path === "string") rewritten.path = relativePath(args.path, root);
  if (args.xlsx !== undefined) rewritten.xlsx = relativeFile(args.xlsx, root);
  if (Array.isArray(args.export)) rewritten.export = args.export.map((entry: unknown) => relativeFile(entry, root));
  return rewritten;
}

export function toolArgsForDispatch(name: string, args: unknown, root: () => string): unknown {
  return name === SPREADSHEET_TOOL ? relativizeSpreadsheetPaths(args, root) : args;
}
