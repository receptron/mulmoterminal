// The cells the grid renders (displayCells.ts), and the one in use among them. On sorted tiles that one keeps its page
// (#4288): a sort that would move it to another page leaves out another tile instead. In use is the one that had the
// keyboard last, not the one that has it now: a screen in front of the grid, the palette or a button takes it for a while.
// The order itself is not touched, as every move to a page counts in it.
import { computed, nextTick, ref, watch, type Ref } from "vue";
import { cellsToDisplay } from "../components/displayCells";
import { pageSlice, zoomedUid, type Cell, type GridState } from "../components/gridTabs";
import { collectionTerminalClaim } from "./collectionTerminalClaim";

/** Un-zoomed, `focusedCellUid` is the only notion of "the terminal I am on". */
export function useShownCells(state: Ref<GridState>, ordered: Readonly<Ref<readonly Cell[]>>, sorted: () => boolean) {
  const focusedCellUid = ref<number | null>(null);
  const inUse = ref<number | null>(null);
  const displayCells = computed(() => {
    const zoomed = zoomedUid(state.value) !== null;
    return cellsToDisplay(ordered.value, state.value.page, zoomed, collectionTerminalClaim.value?.sessionId, sorted() ? inUse.value : null);
  });

  const onFocusCell = (uid: number): void => {
    focusedCellUid.value = uid;
    inUse.value = uid;
  };
  /** The grid is going to this one, which can be the one left out. */
  const goingTo = (uid: number): void => {
    if (uid !== inUse.value) inUse.value = null;
  };

  // Turning the page or picking a sort is asking for what the sort says. Back from enlarged, the page is that cell's.
  watch(
    [() => state.value.page, () => state.value.sortMode, () => zoomedUid(state.value)],
    ([, , enlarged], [, , enlargedBefore]) => {
      inUse.value = enlarged === null ? enlargedBefore : null;
    },
    { flush: "sync" },
  );

  let addedQuietly = false;
  /** `then`, for a change whose new cells were not asked for here: one of them can be the one left out. */
  const quietly = (then: () => void) => (): void => {
    addedQuietly = true;
    void nextTick(() => (addedQuietly = false));
    then();
  };
  watch(
    () => state.value.cells.map((cell) => cell.uid),
    (uids, before) => {
      const onPage = pageSlice([...ordered.value], state.value.page);
      if (!addedQuietly && onPage.some(({ uid }) => uids.includes(uid) && !before.includes(uid))) inUse.value = null;
    },
  );
  return { focusedCellUid, displayCells, onFocusCell, goingTo, quietly };
}
