import type { Cell } from "./gridTabs";
import { cellSlotKey } from "./cellSlotKey";
import { isRemoteHost } from "./remoteCell";

/** The cells to drop when the server says `sessionId`'s cell should close (#4073): this server's
 *  cells showing it whose terminal is not connected. A connected one hears the same decision in its
 *  exit frame and closes itself; any other would resume the session when it next connected. */
export function cellsLeftByClose(cells: readonly Cell[], sessionId: string, connected: (slot: string) => boolean): number[] {
  return cells.filter((cell) => cell.session === sessionId && !isRemoteHost(cell.remoteHost) && !connected(cellSlotKey(cell.id))).map((cell) => cell.uid);
}
