// The grid and the office are two places showing ONE set of cells (officeMode.ts). What each has
// on screen, the enlarged cell and the page, is its own: the office enlarges a conversation, and
// going back to the grid finds it as it was left.
import { insertCellAfter, isOccupied, MAX_TERMINALS, runningCount, type GridState } from "./gridTabs";

/** What a place has on screen. */
export type PlaceView = Pick<GridState, "expanded" | "page">;

export const viewOf = (state: GridState): PlaceView => ({ expanded: state.expanded, page: state.page });

/** The grid with `view` on screen again. A cell it had enlarged that has since been closed is
 *  enlarged no longer. */
export function withView(state: GridState, view: PlaceView): GridState {
  const expanded = state.cells.some((cell) => cell.uid === view.expanded && isOccupied(cell)) ? view.expanded : null;
  return state.expanded === expanded && state.page === view.page ? state : { ...state, expanded, page: view.page };
}

/** No cell to insert after: the new one goes at the end. */
const AT_THE_END = -1;

/** The cells of the grid the office used to keep for itself, added to the one grid.
 *
 *  Earlier versions stored office mode's cells apart from the terminals'. A conversation that was
 *  open there and is not in the grid gets a cell here, so it is still open after the update.
 *  `shown` is the cell that holds the conversation the office had on screen. One nothing was said
 *  in (no session yet) is left behind: there is nothing to come back to. */
export function adoptOfficeGrid(grid: GridState, office: GridState): { state: GridState; shown: number | null } {
  let state = grid;
  let shown: number | null = null;
  const view = viewOf(grid);
  for (const cell of office.cells) {
    if (!isOccupied(cell) || cell.session === null) continue;
    const holder = state.cells.find((existing) => existing.session === cell.session);
    let uid = holder?.uid ?? null;
    if (uid === null && runningCount(state.cells) < MAX_TERMINALS) {
      uid = state.nextUid;
      // Its number in the office's own grid goes: the one grid gives it a number of its own.
      state = insertCellAfter(state, AT_THE_END, cell);
    }
    if (uid !== null && cell.uid === office.expanded) shown = uid;
  }
  // Adding cells pages to them and takes over an enlarged view: the grid's own stays as it was.
  return { state: state === grid ? grid : { ...state, ...view }, shown };
}
