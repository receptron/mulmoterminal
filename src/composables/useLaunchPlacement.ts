// Where a launch from the panel over the stage gets its cell (GridView.vue).
import type { Ref } from "vue";
import { closeCell, isOccupied, zoomedUid, type Cell, type GridState, type NewCell } from "../components/gridTabs";
import { withCellBehind } from "../components/chatPlacement";
import { stillOnScreen, type OnScreen } from "./onScreen";
import { showLaunched } from "./showLaunched";

interface Grid {
  /** Answers the cell shown, or null when there was no room. */
  placeCell: (afterUid: number, cell: NewCell) => number | null;
  showCell: (next: GridState, uid: number) => void;
  keepKeyboardInFront: () => void;
}

/** `asked` is the screen when the launch was asked for, where that was before a wait. Answers whether the cell was placed. */
export function useLaunchPlacement(state: Ref<GridState>, gridView: Ref<Element | null>, { placeCell, showCell, keepKeyboardInFront }: Grid) {
  const inView = (afterUid: number, cell: NewCell, empty: Cell | undefined): boolean => {
    const uid = placeCell(afterUid, cell);
    // Shown again: the cells after the empty one move up, and the one placed can move to the page before.
    if (uid !== null && empty) showCell(closeCell(state.value, empty.uid), uid);
    return uid !== null;
  };
  const behind = (afterUid: number, cell: NewCell, empty: Cell | undefined): boolean => {
    const placed = withCellBehind(state.value, afterUid, cell);
    if (!placed) return false;
    const drops = empty !== undefined && empty.uid !== zoomedUid(state.value);
    state.value = drops ? closeCell(placed.grid, empty.uid) : placed.grid;
    keepKeyboardInFront();
    return true;
  };
  return (afterUid: number, cell: NewCell, asked?: OnScreen): boolean => {
    // The empty launch cell `ensureEntry` keeps on a fresh grid renders the form and NOTHING else —
    // no header, so no close button. Launching from the panel puts a real cell beside it rather than
    // filling it, which would strand that tile for good. Dropped once the grid has something else.
    //
    // Filling it in place is not the alternative it looks like: `autoStart` runs in TerminalCell's
    // `onMounted` and never as a watcher, so a cell already on screen would take the flag and sit there.
    const empty = state.value.cells.find((c) => !isOccupied(c));
    const wentElsewhere = asked !== undefined && !stillOnScreen(asked);
    // The tiles turn to it all the same: a cell on a page not shown never starts.
    const placed = (wentElsewhere && zoomedUid(state.value) !== null ? behind : inView)(afterUid, cell, empty);
    if (placed && !wentElsewhere) showLaunched(gridView.value);
    return placed;
  };
}
