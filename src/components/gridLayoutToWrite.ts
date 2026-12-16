// What a tab writes when it saves the grid, given what another tab may have stored since (#4091).
// Every tab writes its whole layout, so writing only this tab's cells would put a stale copy over a
// newer one. The other tab's cells are carried into the write, never into this tab's grid: a session
// is held by one tab at a time, and showing it here would take it away from the tab that opened it.
import { pageCount, type Cell, type GridState } from "./gridTabs";

/** What this tab has met. `storedCells`: each running cell seen in storage (read or written by it),
 *  as `cellKey` — the pair, because a cell keeps its id when it is closed and started again on another
 *  session. `mineSessions`: each session this tab's grid has held. Both only grow, which is what lets a
 *  missing cell say who removed it. */
export interface SeenCells {
  storedCells: ReadonlySet<string>;
  mineSessions: ReadonlySet<string>;
}

export const cellKey = (cell: Pick<Cell, "id" | "session">): string => `${cell.id} ${cell.session ?? ""}`;

const runningIn = (state: GridState): Cell[] => state.cells.filter((cell) => cell.session !== null);

/** This tab's cells, less those another tab closed: seen in storage, gone from it now. Storage is
 *  matched by id or by session, since a layout stored before cells had ids gets new ones each read. */
function mineStillOpen(mine: GridState, stored: GridState, seen: SeenCells): Cell[] {
  const storedIds = new Set(runningIn(stored).map((cell) => cell.id));
  const storedSessions = new Set(runningIn(stored).map((cell) => cell.session));
  const inStorage = (cell: Cell): boolean => storedIds.has(cell.id) || storedSessions.has(cell.session);
  return mine.cells.filter((cell) => cell.session === null || inStorage(cell) || !seen.storedCells.has(cellKey(cell)));
}

/** The stored cells another tab opened: on a session this tab never held (so not one closed here),
 *  one cell per session (two tabs can each adopt the same unplaced session). */
function openedElsewhere(mine: GridState, stored: GridState, seen: SeenCells): Cell[] {
  const sessionsHere = new Set(runningIn(mine).map((cell) => cell.session));
  const isNew = (cell: Cell): boolean => cell.session !== null && !seen.mineSessions.has(cell.session) && !sessionsHere.has(cell.session);
  const taken = runningIn(stored).filter(isNew);
  return taken.filter((cell, i) => taken.findIndex((other) => other.session === cell.session) === i);
}

/** The stored cells before the one with `id`, nearest first. */
function storedBefore(stored: GridState, id: string): Cell[] {
  const at = stored.cells.findIndex((cell) => cell.id === id);
  return stored.cells.slice(0, at).reverse();
}

/** `cells` with each of `others` after the stored cell it followed (by id or session), or at the end. */
function placed(cells: Cell[], others: Cell[], stored: GridState): Cell[] {
  const out = [...cells];
  others.forEach((cell) => {
    const anchor = storedBefore(stored, cell.id)
      .map((prior) => out.findIndex((here) => here.id === prior.id || (prior.session !== null && here.session === prior.session)))
      .find((at) => at >= 0);
    out.splice(anchor === undefined ? out.length : anchor + 1, 0, cell);
  });
  return out;
}

/** The layout to write for `mine`, this tab's grid, over `stored`, what storage holds now (as
 *  `parseGridState` reads it, or null). This tab's own cells, order and view win; the other tab's
 *  opened and closed cells are kept. Uids given to the carried cells only keep the write's keys apart. */
export function layoutToWrite(mine: GridState, stored: GridState | null, seen: SeenCells): GridState {
  if (stored === null) return mine;
  const kept = mineStillOpen(mine, stored, seen);
  const others = openedElsewhere(mine, stored, seen).map((cell, i) => ({ ...cell, uid: mine.nextUid + i }));
  if (kept.length === mine.cells.length && others.length === 0) return mine;
  const cells = placed(kept, others, stored);
  const expanded = cells.some((cell) => cell.uid === mine.expanded) ? mine.expanded : null;
  const page = Math.min(mine.page, pageCount(cells.length) - 1);
  return { ...mine, cells, expanded, page, nextUid: mine.nextUid + others.length };
}
