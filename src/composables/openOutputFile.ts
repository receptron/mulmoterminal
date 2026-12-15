// A file picked from the header's Outputs menu (#4052) opens the way the same path clicked in the
// terminal would: the right pane first, then the route a click falls back to for that kind of file.
// Never a second rule about where a file may open.
import { tryOpenInPane } from "./filesPaneOpener";
import { localRoutes } from "./terminalFileLinks";
import { openLinkByRoute } from "./terminalFilePathLinkProvider";

export function openOutputFile(absPath: string, cwd: string, session: string | null): void {
  if (tryOpenInPane(absPath, cwd, undefined, false, session)) return;
  openLinkByRoute(absPath, cwd, undefined, localRoutes);
}
