// The layout another tab of this browser saved, taken into this tab's grid (#4091). Every tab writes
// its whole copy on every change, so a tab that missed a newer write would put its stale copy back.
import { pageCount, parseGridState, type Cell, type GridState } from "./gridTabs";

type StoredCell = Omit<Cell, "uid">;

const withoutUid = ({ uid: _uid, ...cell }: Cell): StoredCell => cell;

/** Each running cell of `state` with only the fields a reload keeps, by id. `parseGridState`
 *  decides which fields those are, so this never needs its own list of them. */
function storedFieldsById(state: GridState): Map<string, StoredCell> {
  const stored = parseGridState(JSON.stringify(state))?.cells ?? [];
  return new Map(stored.filter((cell) => cell.session !== null).map((cell) => [cell.id, withoutUid(cell)]));
}

const sameFields = (a: StoredCell, b: StoredCell): boolean => JSON.stringify(a) === JSON.stringify(b);

/** What `cell` carries that a reload does not keep: a launch in flight, a running command. */
function unsavedFieldsOf(cell: Cell, saved: StoredCell | undefined): Partial<Cell> {
  const kept = new Set(Object.keys(saved ?? {}));
  return Object.fromEntries(Object.entries(withoutUid(cell)).filter(([key]) => !kept.has(key)));
}

/** The cells of `stored`, each as this tab's cell when it has one: same `uid`, so its terminal stays. */
function storedCellsHere(current: GridState, stored: GridState): { cells: Cell[]; nextUid: number } {
  const here = new Map(current.cells.map((cell) => [cell.id, cell]));
  const savedHere = storedFieldsById(current);
  const running = stored.cells.filter((cell) => cell.session !== null);
  const fresh = running.filter((cell) => !here.has(cell.id));
  const freshUid = new Map(fresh.map((cell, i) => [cell.id, current.nextUid + i]));
  const cells = running.map((cell): Cell => {
    const fields = withoutUid(cell);
    const mine = here.get(cell.id);
    if (!mine) return { ...fields, uid: freshUid.get(cell.id) ?? current.nextUid };
    const saved = savedHere.get(cell.id);
    if (saved && sameFields(saved, fields)) return mine;
    return { ...unsavedFieldsOf(mine, saved), ...fields, uid: mine.uid };
  });
  return { cells, nextUid: current.nextUid + fresh.length };
}

/** The session cell before `index` in `current` that is still among `kept`, or null. */
function keptCellBefore(current: GridState, index: number, kept: Set<number>): number | null {
  const before = current.cells.slice(0, index).reverse();
  return before.find((cell) => cell.session !== null && kept.has(cell.uid))?.uid ?? null;
}

/** This tab's cells that were never stored (no session), each after the cell it followed. Those
 *  after the last session cell stay last, so the launch cell is still at the end. */
function withUnsavedCells(current: GridState, cells: Cell[]): Cell[] {
  const kept = new Set(cells.map((cell) => cell.uid));
  const lastRunning = current.cells.reduce((last, cell, index) => (cell.session !== null ? index : last), -1);
  const unsaved = current.cells.map((cell, index) => ({ cell, index })).filter(({ cell }) => cell.session === null);
  const trailing = unsaved.filter(({ index }) => index > lastRunning).map(({ cell }) => cell);
  const placed = unsaved.filter(({ index }) => index <= lastRunning).map(({ cell, index }) => ({ cell, after: keptCellBefore(current, index, kept) }));
  const after = (uid: number | null): Cell[] => placed.filter((entry) => entry.after === uid).map((entry) => entry.cell);
  return [...after(null), ...cells.flatMap((cell) => [cell, ...after(cell.uid)]), ...trailing];
}

const sameState = (a: GridState, b: GridState): boolean =>
  a.sortMode === b.sortMode &&
  a.expanded === b.expanded &&
  a.page === b.page &&
  a.cells.length === b.cells.length &&
  a.cells.every((cell, i) => cell === b.cells[i]);

/** `current` with the cells `stored` (another tab's write, as `parseGridState` reads it) holds.
 *  The view (`expanded`, `page`) stays this tab's own. `current` itself when nothing changes. */
export function withOtherTabsCells(current: GridState, stored: GridState): GridState {
  const { cells: storedCells, nextUid } = storedCellsHere(current, stored);
  const cells = withUnsavedCells(current, storedCells);
  const expanded = cells.some((cell) => cell.uid === current.expanded) ? current.expanded : null;
  const page = Math.min(current.page, pageCount(cells.length) - 1);
  const next: GridState = { cells, expanded, page, nextUid, sortMode: stored.sortMode };
  return sameState(current, next) ? current : next;
}
