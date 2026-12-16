import { nextTick, watch, type Ref } from "vue";
import { isOccupied, type Cell, type GridState } from "../components/gridTabs";
import { sortAloneChangedScreen } from "../components/sortAloneChangedScreen";
import { suppressAttachFocusUntilSettled } from "./useTerminalConnections";

// A launch in a cell's own form keeps its id but swaps what it renders, and a sort can move it for that.
const storedCell = (c: Cell): string => `${c.id}:${c.command ? "command" : c.launcher ? "launcher" : isOccupied(c) ? "session" : "empty"}`;

/** The parts of the screen a user changes, read from the grid. */
export interface GridView {
  zoomedUid: number | null;
  listMode: boolean;
  claimedSession: string | null;
}

// Moving a focused tile in the DOM blurs it, so the element is taken before the patch and given its
// focus back after. One that left the screen gets nothing: its keys must not land anywhere else. Focus
// something moved ON purpose in the same patch (a retried terminal focuses itself) is left there.
const focusWasDropped = (): boolean => document.activeElement === null || document.activeElement === document.body;
const giveFocusBack = (typing: Element | null): void => {
  if (typing instanceof HTMLElement && typing !== document.body && typing.isConnected && focusWasDropped()) typing.focus({ preventScroll: true });
};

/** Keep the keyboard where the user is typing when a sort, not the user, changes what the grid shows
 *  (#4072): nothing attached in that patch takes focus, and the keyboard selection does not stay on a
 *  cell the sort took off the screen. */
export function useSortReorderFocus(state: Ref<GridState>, displayCells: Ref<Cell[]>, selectedUid: Ref<number | null>, view: () => GridView): void {
  const snapshot = () => ({
    ...view(),
    page: state.value.page,
    sortMode: state.value.sortMode,
    storedCells: state.value.cells.map(storedCell),
    shownIds: displayCells.value.map((c) => c.id),
  });
  watch(
    snapshot,
    (after, before) => {
      if (!sortAloneChangedScreen(before, after)) return;
      const typing = document.activeElement;
      suppressAttachFocusUntilSettled();
      void nextTick(() => {
        giveFocusBack(typing);
        if (!displayCells.value.some((c) => c.uid === selectedUid.value)) selectedUid.value = null;
      });
    },
    { flush: "pre" },
  );
}
