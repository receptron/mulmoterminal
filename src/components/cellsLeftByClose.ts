import type { Cell } from "./gridTabs";
import { isRemoteHost } from "./remoteCell";

/** Only cells with no connection: a connected cell keeps the exit-frame handling it had. A remote
 *  host's ids belong to another server. */
export function cellsLeftByClose(cells: readonly Cell[], sessionId: string, connected: (cell: Cell) => boolean): Cell[] {
  return cells.filter((cell) => cell.session === sessionId && !isRemoteHost(cell.remoteHost) && !connected(cell));
}

/** The cells after the last one on screen. In the stored order, removing one of these moves no shown
 *  tile; removing an earlier one shifts every tile after it, and one pushed off the page is unmounted,
 *  which ends a command it was running. */
export function cellsAfterScreen<T extends { uid: number }>(ordered: readonly T[], shown: readonly T[]): T[] {
  const shownUids = new Set(shown.map((cell) => cell.uid));
  const lastShown = ordered.reduce((last, cell, index) => (shownUids.has(cell.uid) ? index : last), -1);
  return ordered.slice(lastShown + 1);
}
