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
import { absolutize, absolutizeArtifactPaths } from "./narration-artifact-paths.js";

const ARTIFACTS_DIR = "artifacts";
const ARTIFACTS_PREFIX = `${ARTIFACTS_DIR}/`;

// Every argument of the tool that names a file. A spec walks the package's schema and fails when it
// grows one that is not listed here, so a new file field arrives as a red test, not a refusal.
const SHEET_SOURCES = ["csv", "json", "parquet"] as const;
export const SPREADSHEET_FILE_ARGUMENTS = [
  "path",
  "xlsx.file",
  "export[].file",
  ...SHEET_SOURCES.map((source) => `sheets[].${source}.file`),
  "data.import",
  "data.show.path",
  "data.list",
];

// The root is asked for only when an argument is absolute, as the narration side does: a call that
// names no path must not depend on the artifacts backend being up.
const relativePath = (value: string, root: () => string): string => (path.isAbsolute(value) ? workspaceRelativeArtifact(value, root()) : value);

// Only a folder may be the root itself; a file argument naming it is left for the package to refuse.
const relativeFolder = (value: string, root: () => string): string => (path.isAbsolute(value) && value === root() ? ARTIFACTS_DIR : relativePath(value, root));

const withRewritten = (entry: unknown, key: string, rewrite: (value: string) => string): unknown =>
  isRecord(entry) && typeof entry[key] === "string" ? { ...entry, [key]: rewrite(entry[key]) } : entry;

const withRelativeFile = (entry: unknown, root: () => string): unknown => withRewritten(entry, "file", (value) => relativePath(value, root));

const withRelativeDataset = (data: unknown, root: () => string): unknown => {
  const imported = withRewritten(data, "import", (value) => relativePath(value, root));
  const listed = withRewritten(imported, "list", (value) => relativeFolder(value, root));
  if (!isRecord(listed) || listed.show === undefined) return listed;
  return { ...listed, show: withRewritten(listed.show, "path", (value) => relativePath(value, root)) };
};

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
  if (args.data !== undefined) rewritten.data = withRelativeDataset(args.data, root);
  return rewritten;
}

export function toolArgsForDispatch(name: string, args: unknown, root: () => string): unknown {
  return name === SPREADSHEET_TOOL ? relativizeSpreadsheetPaths(args, root) : args;
}

// The spreadsheet's reply, for the agent. It is NOT rewritten: it quotes calculated cell values,
// which are data, and the package clips a long path and leaves spaces in a file name, so no reading
// of the text can tell a written file from a cell. One line is appended instead: the saved workbook
// as an absolute path, and what `artifacts/` stands for.
export function spreadsheetNarration(narration: string, result: unknown, root: () => string): string {
  if (!narration.includes(ARTIFACTS_PREFIX)) return narration;
  const saved = isRecord(result) && isRecord(result.data) && typeof result.data.sheets === "string" ? result.data.sheets : null;
  const workbook = saved?.startsWith(ARTIFACTS_PREFIX) ? absolutize(saved.slice(ARTIFACTS_PREFIX.length), root()) : null;
  const where = `In the paths above, \`${ARTIFACTS_PREFIX}\` is \`${root()}${path.sep}\`.`;
  const lines = workbook === null ? [where] : [`The saved workbook is \`${workbook}\`. ${where}`];
  return [narration, ...lines].join("\n");
}

export function agentNarration(name: string, narration: string, result: unknown, root: () => string): string {
  return name === SPREADSHEET_TOOL ? spreadsheetNarration(narration, result, root) : absolutizeArtifactPaths(narration, root);
}
