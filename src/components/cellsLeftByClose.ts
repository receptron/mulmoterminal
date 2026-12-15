import type { Cell } from "./gridTabs";
import { isRemoteHost } from "./remoteCell";

/** The cells to drop when the server says `sessionId`'s cell should close (#4073): every cell of this
 *  server showing it, connected or not. Holding a connected one back for its exit frame is not safe:
 *  a cell paged away keeps its socket with no handler to hear the frame, and one still being admitted
 *  gets a plain close and retries, resuming the session. A remote host's ids belong to another server. */
export function cellsLeftByClose(cells: readonly Cell[], sessionId: string): Cell[] {
  return cells.filter((cell) => cell.session === sessionId && !isRemoteHost(cell.remoteHost));
}
