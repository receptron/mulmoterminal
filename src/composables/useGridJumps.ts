// Moving where the grid's keyboard is: to a neighbour (`focus-next` / `focus-prev`, #2106), or to a
// named terminal (the command palette, #2446). The page and the cursor move together: the transform
// brings the target's page on screen, and the focus call is what SHOWS where the keyboard now is
// (the focused cell lifts) as well as where the next keystroke goes.
import { useCellSlotNumbers } from "./cellSlotNumbers";
import { slotKeyOfUid } from "../components/cellSlotKey";
import { nextTick, type Ref } from "vue";
import { jumpTo, moveFocus, moveFocusUid, zoomedUid, type Cell, type GridState } from "../components/gridTabs";
import * as conn from "./useTerminalConnections";
import { useGridSessionJump } from "./gridSessionJump";
import { useGridDeepLink } from "./useGridDeepLink";

/** `order` is the on-screen order as uids — the full list, not the page (GridView's `orderUids`). */
export function useGridJumps(state: Ref<GridState>, focusedCellUid: Ref<number | null>, order: () => readonly number[]) {
  // Every move to a named terminal ends in focusSoon, so this counts them: a link stops following its cell after another.
  let moves = 0;
  const focusSoon = (uid: number | null): void => {
    moves += 1;
    const slot = uid === null ? null : slotKeyOfUid(state.value.cells, uid);
    if (slot !== null) void nextTick(() => conn.focus(slot));
  };
  const moveGridFocus = (dir: -1 | 1): void => {
    const target = moveFocusUid(state.value, order(), focusedCellUid.value, dir);
    state.value = moveFocus(state.value, order(), focusedCellUid.value, dir);
    focusSoon(target);
  };
  const jumpToTerminal = (uid: number): void => {
    if (!state.value.cells.some((cell) => cell.uid === uid)) return;
    state.value = jumpTo(state.value, uid, order());
    focusSoon(uid);
  };
  // The same move by session id, for the screens that know a session and not a cell (#3172).
  useGridSessionJump(state, jumpToTerminal);
  // And by host and session, from a link into the grid (#4123).
  useGridDeepLink(state, order, jumpToTerminal, () => moves);
  useCellSlotNumbers(state);
  // The terminal a command acts on (#2465): the enlarged one, else the one holding the cursor.
  const currentUid = (): number | null => zoomedUid(state.value) ?? focusedCellUid.value;
  const currentCell = (): Cell | null => state.value.cells.find((cell) => cell.uid === currentUid()) ?? null;
  return { focusSoon, moveGridFocus, jumpToTerminal, currentUid, currentCell };
}
