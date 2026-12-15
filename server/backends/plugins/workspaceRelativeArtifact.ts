import path from "node:path";

const ARTIFACTS_DIR = "artifacts";
type PathApi = typeof path;

// `path.relative` normalises first, so `<root>/tmp/../a.csv` or `<root>/a.csv/` would come out as a
// clean `artifacts/a.csv` that the package accepts, where the relative spelling it would refuse.
// Such a path is left as it is for the package to refuse. Windows takes `/` as a separator too, so
// `C:/ws/artifacts/a.json` is a path in normal form there.
const NOT_A_NAME = new Set(["", ".", ".."]);

function isPlainAbsolute(absolute: string, pathApi: PathApi): boolean {
  const separators = pathApi.sep === "\\" ? /[\\/]/ : /\//;
  const rest = absolute.slice(pathApi.parse(absolute).root.length);
  return rest === "" || !rest.split(separators).some((segment) => NOT_A_NAME.has(segment));
}

/** The workspace-relative spelling (`artifacts/spreadsheets/…`) of a workbook path.
 *
 *  The agent is told the ABSOLUTE path of a saved spreadsheet (mcp/narration-artifact-paths.ts),
 *  so that is what it names back (a chart's source, a workbook to edit), while the spreadsheet
 *  package reads only the relative form. A path outside the artifacts root, or with an empty, `.`
 *  or `..` segment, is returned unchanged, for the package to refuse. */
export function workspaceRelativeArtifact(spreadsheet: string, root: string, pathApi: PathApi = path): string {
  if (!pathApi.isAbsolute(spreadsheet) || !isPlainAbsolute(spreadsheet, pathApi)) return spreadsheet;
  const relative = pathApi.relative(root, spreadsheet);
  if (relative === "" || relative.split(pathApi.sep)[0] === ".." || pathApi.isAbsolute(relative)) return spreadsheet;
  return [ARTIFACTS_DIR, ...relative.split(pathApi.sep)].join("/");
}
