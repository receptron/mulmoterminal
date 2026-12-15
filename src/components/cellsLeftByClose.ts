import type { Cell } from "./gridTabs";
import { isRemoteHost } from "./remoteCell";

/** Connected cells too: a paged-away one has no handler for its frame, and one being admitted retries.
 *  A remote host's ids belong to another server. */
export function cellsLeftByClose(cells: readonly Cell[], sessionId: string): Cell[] {
  return cells.filter((cell) => cell.session === sessionId && !isRemoteHost(cell.remoteHost));
}
