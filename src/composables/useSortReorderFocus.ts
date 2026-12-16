import { nextTick, watch, type Ref } from "vue";
import type { Cell, GridState } from "../components/gridTabs";
import { sortAloneChangedScreen } from "../components/sortAloneChangedScreen";
import { suppressAttachFocusUntilSettled } from "./sortEntrantFocus";
import { collectionTerminalClaim } from "./collectionTerminalClaim";

// Moving a focused tile in the DOM blurs it, so the element is taken before the patch and given its
// focus back after. One that left the screen gets nothing: its keys must not land anywhere else. Focus
// something moved ON purpose in the same patch (a retried terminal focuses itself) is left there.
const focusWasDropped = (): boolean => document.activeElement === null || document.activeElement === document.body;
const giveFocusBack = (typing: Element | null): void => {
  if (typing instanceof HTMLElement && typing !== document.body && typing.isConnected && focusWasDropped()) typing.focus({ preventScroll: true });
};

/** Keep the keyboard where the user is typing when a sort, not the user, changes what the grid shows
 *  (#4072): a terminal in a cell that patch brings onto the screen does not take focus, a moved element
 *  gets its focus back, and the keyboard selection does not stay on a cell the sort took away. */
export function useSortReorderFocus(
  state: Ref<GridState>,
  displayCells: Ref<Cell[]>,
  selectedUid: Ref<number | null>,
  zoomedUid: Readonly<Ref<number | null>>,
  listMode: Readonly<Ref<boolean>>,
): void {
  const snapshot = () => ({
    zoomedUid: zoomedUid.value,
    listMode: listMode.value,
    claimedSession: collectionTerminalClaim.value?.sessionId ?? null,
    page: state.value.page,
    sortMode: state.value.sortMode,
    storedIds: state.value.cells.map((c) => c.id),
    shownIds: displayCells.value.map((c) => c.id),
  });
  watch(
    snapshot,
    (after, before) => {
      if (!sortAloneChangedScreen(before, after)) return;
      const typing = document.activeElement;
      const shownBefore = new Set(before.shownIds);
      suppressAttachFocusUntilSettled(displayCells.value.filter((c) => !shownBefore.has(c.id)).map((c) => c.uid));
      void nextTick(() => {
        giveFocusBack(typing);
        if (!displayCells.value.some((c) => c.uid === selectedUid.value)) selectedUid.value = null;
      });
    },
    { flush: "pre" },
  );
}
