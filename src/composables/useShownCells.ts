// The cells the grid renders (displayCells.ts), and the one in use among them. On sorted tiles that one keeps its page
// (#4288): a sort that would move it to another page leaves out another tile instead. In use is the one that had the
// keyboard last, not the one that has it now: a screen in front of the grid, the palette or a button takes it for a while.
// The order itself is not touched, as every move to a page counts in it.
import { computed, ref, watch, type Ref } from "vue";
import { cellsToDisplay, type KeptTile } from "../components/displayCells";
import { pageSlice, zoomedUid, type Cell, type GridState } from "../components/gridTabs";
import { collectionTerminalClaim } from "./collectionTerminalClaim";
import { officeMode } from "./officeMode";
import { tileUidOf } from "./sortEntrantFocus";

interface TileInUse {
  uid: number;
  /** The page and the sort it was used in: it is kept there and nowhere else. */
  page: number;
  sortMode: string;
}

const focusedTile = (): number | null => document.activeElement && tileUidOf(document.activeElement);

/** Un-zoomed, `focusedCellUid` is the only notion of "the terminal I am on". */
export function useShownCells(state: Ref<GridState>, ordered: Readonly<Ref<readonly Cell[]>>, sorted: () => boolean) {
  const focusedCellUid = ref<number | null>(null);
  const inUse = ref<TileInUse | null>(null);
  // Not to be the ones left out: added since the one in use took the keyboard, and the one the grid last went to.
  const added = ref<readonly number[]>([]);
  const target = ref<number | null>(null);
  const kept = computed((): KeptTile | null => {
    const tile = inUse.value;
    if (tile === null || !sorted() || tile.page !== state.value.page || tile.sortMode !== state.value.sortMode) return null;
    return { uid: tile.uid, wanted: [...added.value.filter((uid) => uid !== target.value), ...(target.value === null ? [] : [target.value])] };
  });
  const displayCells = computed(() =>
    cellsToDisplay(ordered.value, state.value.page, zoomedUid(state.value) !== null, collectionTerminalClaim.value?.sessionId, kept.value),
  );

  const setInUse = (tile: TileInUse | null): void => {
    inUse.value = tile;
    added.value = [];
    target.value = null;
  };
  const use = (uid: number): void => {
    const { page, sortMode } = state.value;
    const already = inUse.value?.uid === uid && inUse.value.page === page && inUse.value.sortMode === sortMode;
    if (!already && zoomedUid(state.value) === null) setInUse({ uid, page, sortMode });
  };
  const onFocusCell = (uid: number): void => {
    focusedCellUid.value = uid;
    use(uid);
  };
  const goingTo = (uid: number): void => {
    target.value = uid;
  };

  const view = [() => state.value.page, () => state.value.sortMode, () => zoomedUid(state.value)] as const;
  // Leaving the office brings back the page it was entered from. The tile in use there still is, unless the chat had the
  // keyboard since: it gets it back in its tile.
  let enlargedByOffice = officeMode.value;
  // Turning the page or picking a sort is asking for what the sort says. Back in tiles, the page is the enlarged cell's.
  watch(view, ([page, , enlarged], [, , enlargedBefore]) => {
    if (enlarged !== null) {
      if (enlarged !== enlargedBefore) enlargedByOffice = officeMode.value;
    } else if (enlargedBefore === null) setInUse(null);
    else if (enlargedByOffice && focusedCellUid.value !== enlargedBefore) return;
    else if (pageSlice([...ordered.value], page).some(({ uid }) => uid === enlargedBefore)) use(enlargedBefore);
  });
  // The keyboard can come through that without moving, and then nothing says again which tile has it.
  watch(
    view,
    () => {
      const uid = focusedTile();
      if (uid !== null && displayCells.value.some((cell) => cell.uid === uid)) use(uid);
    },
    { flush: "post" },
  );
  watch(
    () => state.value.cells.map((cell) => cell.uid),
    (uids, before) => {
      added.value = [...added.value.filter((uid) => uids.includes(uid)), ...uids.filter((uid) => !before.includes(uid))];
    },
  );
  return { focusedCellUid, displayCells, onFocusCell, goingTo };
}
