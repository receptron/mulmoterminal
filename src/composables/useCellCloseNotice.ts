import { onBeforeUnmount, watch, type Ref } from "vue";
import { usePubSub } from "./usePubSub";
import { CELL_CLOSE_CHANNEL, isCellCloseEvent } from "../../common/cellCloseChannel";
import { cellsAfterScreen, cellsLeftByClose, markedCellsShown, marksStillHeld, type ClosedSessionMark } from "../components/cellsLeftByClose";
import { cellSlotKey } from "../components/cellSlotKey";
import type { Cell, GridState } from "../components/gridTabs";
import { slotLive, takeAttachFocusHold } from "./useTerminalConnections";

type CloseNoticeGrid = {
  state: Ref<GridState>;
  /** Every cell in the grid's order, and the ones mounted now: each of those hears its own exit frame. */
  ordered: Ref<readonly Cell[]>;
  shown: Ref<readonly Cell[]>;
  /** A sorted order reads live status and priorities that a removal can change, so a cell is taken at
   *  once only in the stored order, and only after the screen, where removing it moves no shown tile. */
  reorderable: Ref<boolean>;
};

/** Act on the server's cell-close notice (#4073) for the cells no exit frame reaches: one not shown
 *  since the load, a worker added unrevealed, or one paged away whose frame landed with no view to hear
 *  it (#4086). Dropped now when that moves no shown tile; otherwise marked and dropped as it is next
 *  shown, before it mounts and resumes the session. `forget` is for a session placed again: it is live. */
export function useCellCloseNotice(grid: CloseNoticeGrid, drop: (cell: Cell) => void): { forget: (session: string) => void } {
  const cells = (): readonly Cell[] => grid.state.value.cells;
  const droppableNow = (): readonly Cell[] => (grid.reorderable.value ? cellsAfterScreen(grid.ordered.value, grid.shown.value) : []);
  let marks: ClosedSessionMark[] = [];
  const dropNow = (cell: Cell): void => {
    // Its attach never ran, so the focus hold a hidden worker was added with is still waiting.
    takeAttachFocusHold(cellSlotKey(cell.id));
    drop(cell);
  };
  const { subscribe } = usePubSub();
  const unsubscribe = subscribe(CELL_CLOSE_CHANNEL, (data) => {
    if (!isCellCloseEvent(data)) return;
    const shownUids = new Set(grid.shown.value.map((cell) => cell.uid));
    const unheard = cellsLeftByClose(cells(), data.sessionId, () => false).filter((cell) => !shownUids.has(cell.uid));
    const now = new Set(cellsLeftByClose(droppableNow(), data.sessionId, (cell) => slotLive(cellSlotKey(cell.id))).map((cell) => cell.uid));
    unheard.filter((cell) => now.has(cell.uid)).forEach(dropNow);
    marks = [...marks, ...unheard.filter((cell) => !now.has(cell.uid)).map((cell) => ({ uid: cell.uid, session: data.sessionId }))];
  });
  // Before the render that would mount them: mounted, a cell connects and the server resumes its session.
  watch(
    grid.shown,
    (shown) => {
      marks = marksStillHeld(marks, cells());
      const due = markedCellsShown(marks, shown);
      marks = marks.filter((mark) => !due.some((cell) => cell.uid === mark.uid));
      due.forEach(dropNow);
    },
    { flush: "pre" },
  );
  onBeforeUnmount(unsubscribe);
  return { forget: (session) => (marks = marks.filter((mark) => mark.session !== session)) };
}
