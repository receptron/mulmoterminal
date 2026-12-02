// The key a grid cell's terminal connection is filed under: the cell's own id, which the grid keeps
// with the cell, rather than its number, which the grid assigns again from the cell's position
// every time it is read. A connection outlives the component that drew it, so a key that can move
// to another cell hands that cell a terminal that is not its own.
import type { Cell } from "./gridTabs";

const CELL_SLOT_PREFIX = "cell-";

export const cellSlotKey = (cellId: string): string => `${CELL_SLOT_PREFIX}${cellId}`;

/** The id inside a cell's slot key, or null for a key that is not a cell's (the single view, a run). */
export const cellIdOfSlotKey = (key: string): string | null => (key.startsWith(CELL_SLOT_PREFIX) ? key.slice(CELL_SLOT_PREFIX.length) || null : null);

/** The slot key of the cell numbered `uid`, or null when the grid has no such cell. */
export function slotKeyOfUid(cells: readonly Pick<Cell, "uid" | "id">[], uid: number): string | null {
  const cell = cells.find((candidate) => candidate.uid === uid);
  return cell ? cellSlotKey(cell.id) : null;
}

/** The number of the cell whose slot key this is, or null when it names no cell of the grid. */
export function uidOfSlotKey(cells: readonly Pick<Cell, "uid" | "id">[], key: string): number | null {
  const id = cellIdOfSlotKey(key);
  return id === null ? null : (cells.find((cell) => cell.id === id)?.uid ?? null);
}
