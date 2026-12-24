// Where a launch from the panel over the stage gets its cell (GridView.vue).
import type { Ref } from "vue";
import { closeCell, isOccupied, zoomedUid, type Cell, type GridState, type NewCell } from "../components/gridTabs";
import { withCellBehind } from "../components/chatPlacement";
import { screenInFront, showGridAtChoice } from "./gridCover";
import { staysForInput } from "./launchedBehind";
import { stillWaitingFor, type OnScreen } from "./onScreen";
import { tileUidOf } from "./sortEntrantFocus";

interface Grid {
  /** Answers the cell shown, or null when there was no room. A `quiet` one does not ask for the keyboard. */
  placeCell: (afterUid: number, cell: NewCell, how?: { quiet: boolean }) => number | null;
  showCell: (next: GridState, uid: number) => void;
  keepKeyboardInFront: () => void;
}

/** Brings the grid to the front with a cell just chosen on a screen over it, unless that would lose what was entered there. The
 *  office's chat is the grid, and stays. */
export function showOverScreenInFront(): void {
  if (screenInFront.value && !staysForInput()) showGridAtChoice();
}

const hasKeyboard = ({ uid }: Cell): boolean => document.activeElement !== null && tileUidOf(document.activeElement) === uid;

/** `asked` is the screen when the launch was asked for, where that was before a wait. Answers whether the cell was placed. */
export function useLaunchPlacement(state: Ref<GridState>, { placeCell, showCell, keepKeyboardInFront }: Grid) {
  const inView = (afterUid: number, cell: NewCell, empty: Cell | undefined, quiet = false): boolean => {
    const uid = placeCell(afterUid, cell, { quiet });
    // Shown again: the cells after the empty one move up, and the one placed can move to the page before.
    if (uid !== null && empty) showCell(closeCell(state.value, empty.uid), uid);
    return uid !== null;
  };
  // On the tiles its page is turned to all the same: a cell on another one is not mounted, and would never start.
  const besideTyping = (afterUid: number, cell: NewCell, empty: Cell | undefined): boolean => {
    const placed = inView(afterUid, cell, empty, true);
    if (placed) keepKeyboardInFront();
    return placed;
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
    if (asked !== undefined && !stillWaitingFor(asked)) {
      // A launch form being filled in is not closed for the new terminal.
      const unused = empty && !hasKeyboard(empty) ? empty : undefined;
      const left = (zoomedUid(state.value) === null ? besideTyping : behind)(afterUid, cell, unused);
      if (left) staysForInput();
      return left;
    }
    const placed = inView(afterUid, cell, empty);
    if (placed) showOverScreenInFront();
    return placed;
  };
}
