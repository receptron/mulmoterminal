// Moving where the grid's keyboard is: to a neighbour (`focus-next` / `focus-prev`, #2106), or to a
// named terminal (the command palette, #2446). The page and the cursor move together: the transform
// brings the target's page on screen, and the focus call is what SHOWS where the keyboard now is
// (the focused cell lifts) as well as where the next keystroke goes.
import { useCellSlotNumbers } from "./cellSlotNumbers";
import { slotKeyOfUid } from "../components/cellSlotKey";
import { nextTick, type Ref } from "vue";
import { jumpTo, moveFocus, moveFocusUid, toggleExpand, zoomedUid, type Cell, type GridState } from "../components/gridTabs";
import * as conn from "./useTerminalConnections";
import { letGoOfPressed, useWentTo } from "./lateRemoteFocus";
import { useGridSessionJump } from "./gridSessionJump";
import { useGridDeepLink, type LinkedCells } from "./useGridDeepLink";
import { noteTileInUse } from "./typingPlace";

interface CursorCell {
  focusedCellUid: Ref<number | null>;
  displayCells: Readonly<Ref<readonly Cell[]>>;
  /** Hears which cell the grid is going to. */
  goingTo: (uid: number) => void;
}

/** `order` is the on-screen order as uids — the full list, not the page (GridView's `orderUids`). */
export function useGridJumps(state: Ref<GridState>, cursor: CursorCell, order: () => readonly number[], links: LinkedCells) {
  const { focusedCellUid, displayCells } = cursor;
  noteTileInUse(focusedCellUid);
  const { wentTo, goingTo: noteWentTo } = useWentTo(() => state.value.cells);
  const goingTo = (uid: number): void => {
    cursor.goingTo(uid);
    noteWentTo(uid);
  };
  const focusSoon = (uid: number | null): void => {
    const slot = uid === null ? null : slotKeyOfUid(state.value.cells, uid);
    if (slot !== null) void nextTick(() => conn.focus(slot));
    if (uid !== null) goingTo(uid);
  };
  const moveGridFocus = (dir: -1 | 1): void => {
    const target = moveFocusUid(state.value, order(), focusedCellUid.value, dir);
    state.value = moveFocus(state.value, order(), focusedCellUid.value, dir);
    focusSoon(target);
  };
  const jumpToTerminal = (uid: number): void => {
    if (!state.value.cells.some((cell) => cell.uid === uid)) return;
    state.value = jumpTo(state.value, uid, order());
    // As paging does: a target with no terminal (a gone host) never takes the cursor from a cell that left the screen.
    if (!displayCells.value.some((cell) => cell.uid === focusedCellUid.value)) focusedCellUid.value = null;
    focusSoon(uid);
  };
  const toggleEnlarged = (uid: number): void => {
    state.value = toggleExpand(state.value, uid, order());
    letGoOfPressed(state.value.cells.filter((cell) => cell.uid === uid));
  };
  // The same move by session id, for the screens that know a session and not a cell (#3172).
  useGridSessionJump(state, jumpToTerminal);
  // And by host and session, from a link into the grid (#4123).
  const { pageTurnedByLink } = useGridDeepLink(state, order, jumpToTerminal, links);
  useCellSlotNumbers(state);
  // The terminal a command acts on (#2465): the enlarged one, else the one holding the cursor.
  const currentUid = (): number | null => zoomedUid(state.value) ?? focusedCellUid.value;
  const currentCell = (): Cell | null => state.value.cells.find((cell) => cell.uid === currentUid()) ?? null;
  return { focusSoon, moveGridFocus, jumpToTerminal, toggleEnlarged, currentUid, currentCell, pageTurnedByLink, wentTo, goingTo };
}
