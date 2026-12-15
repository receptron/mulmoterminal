import path from "node:path";

const ARTIFACTS_DIR = "artifacts";

/** The workspace-relative spelling (`artifacts/spreadsheets/…`) of a workbook path.
 *
 *  The agent is told the ABSOLUTE path of a saved spreadsheet (mcp/narration-artifact-paths.ts),
 *  so that is what it names back (a chart's source, a workbook to edit), while the spreadsheet
 *  package reads only the
 *  relative form. A path outside the artifacts root is returned unchanged, for the package to
 *  refuse. */
export function workspaceRelativeArtifact(spreadsheet: string, root: string): string {
  if (!path.isAbsolute(spreadsheet)) return spreadsheet;
  const relative = path.relative(root, spreadsheet);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) return spreadsheet;
  return [ARTIFACTS_DIR, ...relative.split(path.sep)].join("/");
}
