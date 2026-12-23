import { onBeforeUnmount, watch, type Ref } from "vue";
import { usePubSub } from "./usePubSub";
import { CELL_CLOSE_CHANNEL, isCellCloseEvent } from "../../common/cellCloseChannel";
import { cellsAfterScreen, cellsLeftByClose, markedCellsShown, marksStillHeld, type ClosedSessionMark } from "../components/cellsLeftByClose";
import { cellSlotKey } from "../components/cellSlotKey";
import type { Cell, GridState } from "../components/gridTabs";
import { onSlotClosed } from "./slotAnnouncements";
import { release, slotLive, takeAttachFocusHold } from "./useTerminalConnections";
import { suppressAttachFocusUntilSettled } from "./sortEntrantFocus";
import { useWaitingHolds } from "./useSortReorderFocus";

/** The user opened the session in this cell, and its terminal has begun to. One not yet shown has not, so a close goes first. */
const isOpening = (cell: Cell): boolean => cell.opened === true && slotLive(cellSlotKey(cell.id));

type CloseNoticeGrid = {
  state: Ref<GridState>;
  /** Every cell in the grid's order, and the ones mounted now: each of those hears its own exit frame. */
  ordered: Ref<readonly Cell[]>;
  shown: Ref<readonly Cell[]>;
  /** A sorted order reads live status and priorities that a removal can change, so a cell is taken at
   *  once only in the stored order, and only after the screen, where removing it moves no shown tile. */
  reorderable: Ref<boolean>;
  /** The server has answered for a cell that stays: it is no longer one the user is opening. */
  answered: (cell: Cell) => void;
};

// The grid's marks, for a reader that must not count a cell going as one still there (a link into the grid).
let marksShown: readonly ClosedSessionMark[] = [];
/** Whether the server closed this cell and it is only waiting to be dropped before it is next shown. */
export const cellClosing = (uid: number): boolean => marksShown.some((mark) => mark.uid === uid);

function useDrops(grid: CloseNoticeGrid, drop: (cell: Cell) => void) {
  const dropNow = (cell: Cell): void => {
    // Its attach never ran, so the focus hold a hidden worker was added with is still waiting.
    takeAttachFocusHold(cellSlotKey(cell.id));
    drop(cell);
  };
  const holdWaiting = useWaitingHolds(grid.state);
  const dropShown = (due: readonly Cell[]): void => {
    const shownBefore = new Set(grid.shown.value.map((cell) => cell.uid));
    const enlargedBefore = grid.state.value.expanded;
    due.forEach(dropNow);
    // The cell that moves up into the gap, or is enlarged in place of the one that went, was brought by this drop, not by
    // the user: it must not take the keyboard.
    const entrants = grid.shown.value.filter((cell) => !shownBefore.has(cell.uid));
    const { expanded } = grid.state.value;
    const enlarged = expanded === null || expanded === enlargedBefore ? [] : [expanded];
    suppressAttachFocusUntilSettled([...entrants.map((cell) => cell.uid), ...enlarged]);
    holdWaiting(entrants);
  };
  return { dropNow, dropShown };
}

/** Act on the server's cell-close notice (#4073) for the cells no exit frame reaches: one not shown
 *  since the load, a worker added unrevealed, or one paged away whose frame landed with no view to hear
 *  it (#4086). Dropped now when that moves no shown tile; otherwise marked and dropped as it is next
 *  shown, before it mounts and resumes the session. `forget` is for a session placed again: it is live. */
export function useCellCloseNotice(
  grid: CloseNoticeGrid,
  drop: (cell: Cell) => void,
  heard: (session: string) => void = () => {},
): { forget: (session: string) => void } {
  const cells = (): readonly Cell[] => grid.state.value.cells;
  const droppableNow = (): readonly Cell[] => (grid.reorderable.value ? cellsAfterScreen(grid.ordered.value, grid.shown.value) : []);
  let marks: ClosedSessionMark[] = [];
  const setMarks = (next: ClosedSessionMark[]): void => {
    marks = next;
    marksShown = next;
  };
  const { dropNow, dropShown } = useDrops(grid, drop);
  // A cell that connected without having heard of the close: reloaded since, or sorted on screen ahead of the notice (#4216).
  // One that cannot go without moving the shown tiles stays, and asks the server again when it is shown: another tab may
  // have opened the session by then.
  const offSlotClosed = onSlotClosed((slotKey) => {
    const cell = cells().find((candidate) => cellSlotKey(candidate.id) === slotKey);
    if (!cell) return;
    release(slotKey);
    const isIn = (some: readonly Cell[]): boolean => some.some(({ uid }) => uid === cell.uid);
    if (isIn(grid.shown.value)) dropShown([cell]);
    else if (isIn(droppableNow())) dropNow(cell);
    else if (cell.opened) grid.answered(cell);
  });
  const { subscribe } = usePubSub();
  const unsubscribe = subscribe(CELL_CLOSE_CHANNEL, (data) => {
    if (!isCellCloseEvent(data)) return;
    heard(data.sessionId);
    const shownUids = new Set(grid.shown.value.map((cell) => cell.uid));
    const unheard = cellsLeftByClose(cells(), data.sessionId, () => false, isOpening).filter((cell) => !shownUids.has(cell.uid));
    const now = new Set(cellsLeftByClose(droppableNow(), data.sessionId, (cell) => slotLive(cellSlotKey(cell.id)), isOpening).map((cell) => cell.uid));
    unheard.filter((cell) => now.has(cell.uid)).forEach(dropNow);
    const marked = unheard.filter((cell) => !now.has(cell.uid));
    // A slot paged away saw its exit with no view; kept, it would show that ended terminal to a session placed again.
    marked.forEach((cell) => release(cellSlotKey(cell.id)));
    setMarks([...marks, ...marked.map((cell) => ({ uid: cell.uid, session: data.sessionId }))]);
  });
  // Before the render that would mount them: mounted, a cell connects and the server resumes its session.
  watch(
    grid.shown,
    (shown) => {
      const held = marksStillHeld(marks, cells());
      const due = markedCellsShown(held, shown);
      setMarks(held.filter((mark) => !due.some((cell) => cell.uid === mark.uid)));
      if (due.length > 0) dropShown(due);
    },
    { flush: "pre" },
  );
  onBeforeUnmount(() => {
    unsubscribe();
    offSlotClosed();
    setMarks([]);
  });
  return { forget: (session) => setMarks(marks.filter((mark) => mark.session !== session)) };
}
