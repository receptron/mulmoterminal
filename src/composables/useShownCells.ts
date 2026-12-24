// The cells the grid renders (displayCells.ts), and the one in use among them. On sorted tiles that one keeps its page
// (#4288): a sort that would move it to another page leaves out another tile instead. In use is the one that had the
// keyboard last, not the one that has it now: a screen in front of the grid, the palette or a button takes it for a while.
// The order itself is not touched, as every move to a page counts in it.
import { computed, ref, watch, type Ref } from "vue";
import { cellsToDisplay } from "../components/displayCells";
import { pageSlice, zoomedUid, type Cell, type GridState } from "../components/gridTabs";
import { collectionTerminalClaim } from "./collectionTerminalClaim";
import { tileUidOf } from "./sortEntrantFocus";

/** Un-zoomed, `focusedCellUid` is the only notion of "the terminal I am on". */
export function useShownCells(state: Ref<GridState>, ordered: Readonly<Ref<readonly Cell[]>>, sorted: () => boolean) {
  const focusedCellUid = ref<number | null>(null);
  const inUse = ref<number | null>(null);
  // Not to be the ones left out: gone to, or added since the one in use took the keyboard.
  const wanted = ref<ReadonlySet<number>>(new Set());
  const displayCells = computed(() => {
    const kept = sorted() && inUse.value !== null ? { uid: inUse.value, wanted: wanted.value } : null;
    return cellsToDisplay(ordered.value, state.value.page, zoomedUid(state.value) !== null, collectionTerminalClaim.value?.sessionId, kept);
  });

  const use = (uid: number | null): void => {
    if (uid === inUse.value) return;
    inUse.value = uid;
    wanted.value = new Set();
  };
  const want = (uids: readonly number[]): void => {
    wanted.value = new Set([...wanted.value, ...uids]);
  };
  const onFocusCell = (uid: number): void => {
    focusedCellUid.value = uid;
    use(uid);
  };
  const goingTo = (uid: number): void => want([uid]);

  const view = [() => state.value.page, () => state.value.sortMode, () => zoomedUid(state.value)] as const;
  // Turning the page or picking a sort is asking for what the sort says. Back in tiles, the page is the enlarged cell's,
  // but not when the office is left: that brings back the page it was entered from.
  watch(
    view,
    ([page, , enlarged], [, , enlargedBefore]) => {
      const onPage = enlarged === null && pageSlice([...ordered.value], page).some(({ uid }) => uid === enlargedBefore);
      use(onPage ? enlargedBefore : null);
    },
    { flush: "sync" },
  );
  // The keyboard can come through that without moving, and then nothing says again which tile has it.
  watch(
    view,
    () => {
      const uid = document.activeElement && tileUidOf(document.activeElement);
      if (uid !== null && displayCells.value.some((cell) => cell.uid === uid)) use(uid);
    },
    { flush: "post" },
  );
  watch(
    () => state.value.cells.map((cell) => cell.uid),
    (uids, before) => want(uids.filter((uid) => !before.includes(uid))),
  );
  return { focusedCellUid, displayCells, onFocusCell, goingTo };
}
