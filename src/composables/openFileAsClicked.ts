// A path opened from outside the terminal — a pick in the header's Outputs menu (#4052), a file link
// in the conversation pane (#4033) — goes where the same path clicked in that cell's terminal goes:
// the right pane first, then the route a click falls back to for that kind of file. Never a second
// rule about where a file may open.
import type { FileLocation } from "../../common/filePathLocation";
import { tryOpenInPane } from "./filesPaneOpener";
import { pathWithinCwd } from "./pathWithinCwd";
import { localRoutes, noRoutes } from "./terminalFileLinks";
import { openLinkByRoute } from "./terminalFilePathLinkProvider";

export interface FileClick {
  session: string | null;
  location?: FileLocation | undefined;
  newTab?: boolean;
  /** The remote host the cell runs on (#3506), null or absent for this machine. */
  host?: string | null;
}

/** Whether the path is one this cell's terminal would link at all: a remote cell's only reaches
 *  under its directory, since nothing here can read that machine's other files. */
export const linksAsClicked = (path: string, cwd: string, host: string | null): boolean => host === null || pathWithinCwd(path, cwd) !== null;

export function openFileAsClicked(path: string, cwd: string, click: FileClick): void {
  const host = click.host ?? null;
  if (!linksAsClicked(path, cwd, host)) return;
  if (tryOpenInPane(path, cwd, click.location, click.newTab ?? false, click.session, host)) return;
  openLinkByRoute(path, cwd, click.location, host === null ? localRoutes : noRoutes);
}
