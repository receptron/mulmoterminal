import type { Cell } from "./gridTabs";
import { isRemoteHost } from "./remoteCell";

/** Only cells with no connection: a connected cell keeps the exit-frame handling it had. A remote
 *  host's ids belong to another server, and a cell `opening` the session for the user is newer than the
 *  close. */
export function cellsLeftByClose(cells: readonly Cell[], sessionId: string, connected: (cell: Cell) => boolean, opening: (cell: Cell) => boolean): Cell[] {
  return cells.filter((cell) => cell.session === sessionId && !opening(cell) && !isRemoteHost(cell.remoteHost) && !connected(cell));
}

/** The cells after the last one on screen. In the stored order, removing one of these moves no shown
 *  tile; removing an earlier one shifts every tile after it, pushing one off the page and bringing
 *  another on, unasked. */
export function cellsAfterScreen<T extends { uid: number }>(ordered: readonly T[], shown: readonly T[]): T[] {
  const shownUids = new Set(shown.map((cell) => cell.uid));
  const lastShown = ordered.reduce((last, cell, index) => (shownUids.has(cell.uid) ? index : last), -1);
  return ordered.slice(lastShown + 1);
}

/** A closed session's cell that could not be dropped when the notice came: its uid and the session. */
export type ClosedSessionMark = { uid: number; session: string | null };

/** The marked cells now about to be shown that still hold the session the notice closed. */
export function markedCellsShown<T extends { uid: number; session: string | null }>(marks: readonly ClosedSessionMark[], shown: readonly T[]): T[] {
  return shown.filter((cell) => marks.some((mark) => mark.uid === cell.uid && mark.session === cell.session));
}

/** The marks still worth keeping: their cell exists and still holds the session that was closed. */
export function marksStillHeld(marks: readonly ClosedSessionMark[], cells: readonly { uid: number; session: string | null }[]): ClosedSessionMark[] {
  return marks.filter((mark) => cells.some((cell) => cell.uid === mark.uid && cell.session === mark.session));
}
