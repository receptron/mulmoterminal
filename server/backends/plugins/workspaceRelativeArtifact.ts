import path from "node:path";

const ARTIFACTS_DIR = "artifacts";

// `path.relative` normalises first, so `<root>/tmp/../a.csv` or `<root>/a.csv/` would come out as a
// clean `artifacts/a.csv` that the package accepts, where the relative spelling it would refuse.
// Such a path is left as it is for the package to refuse.
const isNormalised = (absolute: string): boolean => path.normalize(absolute) === absolute && !absolute.endsWith(path.sep) && !absolute.endsWith("/");

/** The workspace-relative spelling (`artifacts/spreadsheets/…`) of a workbook path.
 *
 *  The agent is told the ABSOLUTE path of a saved spreadsheet (mcp/narration-artifact-paths.ts),
 *  so that is what it names back (a chart's source, a workbook to edit), while the spreadsheet
 *  package reads only the relative form. A path outside the artifacts root, or not in normal form,
 *  is returned unchanged, for the package to refuse. */
export function workspaceRelativeArtifact(spreadsheet: string, root: string): string {
  if (!path.isAbsolute(spreadsheet) || !isNormalised(spreadsheet)) return spreadsheet;
  const relative = path.relative(root, spreadsheet);
  if (relative === "" || relative.split(path.sep)[0] === ".." || path.isAbsolute(relative)) return spreadsheet;
  return [ARTIFACTS_DIR, ...relative.split(path.sep)].join("/");
}
