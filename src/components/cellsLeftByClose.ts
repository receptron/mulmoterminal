import type { Cell } from "./gridTabs";
import { isRemoteHost } from "./remoteCell";

/** Only cells with no connection: a connected cell hears its own exit frame and closes on that, as
 *  before. A remote host's ids belong to another server. */
export function cellsLeftByClose(cells: readonly Cell[], sessionId: string, connected: (cell: Cell) => boolean): Cell[] {
  return cells.filter((cell) => cell.session === sessionId && !isRemoteHost(cell.remoteHost) && !connected(cell));
}
