// The cells the grid renders (displayCells.ts), and the one in use among them. On sorted tiles that one keeps its page
// (#4288): a sort that would move it to another page leaves out another tile instead. In use is the one that had the
// keyboard last, not the one that has it now: a screen in front of the grid, the palette or a button takes it for a while.
// The order itself is not touched, as every move to a page counts in it.
import { computed, ref, shallowRef, watch, type Ref } from "vue";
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
  /** The order when it was first used, and the cells in it. */
  order: string;
  known: ReadonlySet<number>;
  /** The cell the grid last went to since, after the one that had the keyboard then. */
  goneTo: readonly number[];
}

const focusedTile = (): number | null => document.activeElement && tileUidOf(document.activeElement);

// Not to be the ones left out: those added since the tile was first used, the latest last, and those gone to.
const wantedBeside = ({ known, goneTo }: TileInUse, ordered: readonly Cell[]): number[] => {
  const added = ordered.map(({ uid }) => uid).filter((uid) => !known.has(uid) && !goneTo.includes(uid));
  return [...added.sort((a, b) => a - b), ...goneTo];
};

/** Un-zoomed, `focusedCellUid` is the only notion of "the terminal I am on". */
export function useShownCells(state: Ref<GridState>, ordered: Readonly<Ref<readonly Cell[]>>, sorted: () => boolean) {
  const focusedCellUid = ref<number | null>(null);
  const orderKey = computed(() => ordered.value.map(({ uid }) => uid).join());
  // Using another tile moves none of them, as a button being pressed would move away before its click: the tile kept until
  // then is `inUse`, and `usedSince` takes its place with the next change of the order. So what is shown is worked out from
  // `tileToKeep` alone, and `use` leaves that as it is.
  const inUse = shallowRef<TileInUse | null>(null);
  const usedSince = shallowRef<TileInUse | null>(null);
  const tileToKeep = computed(() => (usedSince.value && usedSince.value.order !== orderKey.value ? usedSince.value : inUse.value));
  const isOfThisView = ({ page, sortMode }: TileInUse): boolean => page === state.value.page && sortMode === state.value.sortMode;
  const kept = computed((): KeptTile | null => {
    const tile = tileToKeep.value;
    if (tile === null || !sorted() || !isOfThisView(tile)) return null;
    return { uid: tile.uid, wanted: wantedBeside(tile, ordered.value) };
  });
  const displayCells = computed(() =>
    cellsToDisplay(ordered.value, state.value.page, zoomedUid(state.value) !== null, collectionTerminalClaim.value?.sessionId, kept.value),
  );

  const keep = (tile: TileInUse | null): void => {
    inUse.value = tile;
    usedSince.value = null;
  };
  const asUsedNow = (uid: number): TileInUse => {
    const { page, sortMode } = state.value;
    return { uid, page, sortMode, order: orderKey.value, known: new Set(ordered.value.map((cell) => cell.uid)), goneTo: [] };
  };
  const use = (uid: number): void => {
    const last = usedSince.value ?? inUse.value;
    if ((last?.uid === uid && isOfThisView(last)) || zoomedUid(state.value) !== null) return;
    inUse.value = tileToKeep.value;
    usedSince.value = asUsedNow(uid);
  };
  watch(tileToKeep, (tile) => tile !== null && tile === usedSince.value && keep(tile));
  const onFocusCell = (uid: number): void => {
    focusedCellUid.value = uid;
    use(uid);
  };
  const goingTo = (uid: number): void => {
    const used = usedSince.value;
    if (inUse.value) inUse.value = { ...inUse.value, goneTo: used && used.uid !== uid ? [used.uid, uid] : [uid] };
    if (used) usedSince.value = { ...used, goneTo: [uid] };
  };

  const view = [() => state.value.page, () => state.value.sortMode, () => zoomedUid(state.value)] as const;
  // Leaving the office brings back the page it was entered from. The tile in use there still is, unless the chat had the
  // keyboard since: it gets it back in its tile.
  let enlargedByOffice = officeMode.value;
  // Turning the page or picking a sort is asking for what the sort says. Back in tiles, the page is the enlarged cell's.
  watch(view, ([page, , enlarged], [, , enlargedBefore]) => {
    if (enlarged !== null) {
      if (enlarged !== enlargedBefore) enlargedByOffice = officeMode.value;
    } else if (enlargedBefore === null) keep(usedSince.value && isOfThisView(usedSince.value) ? usedSince.value : null);
    else if (enlargedByOffice && focusedCellUid.value !== enlargedBefore) return;
    else if (pageSlice([...ordered.value], page).some(({ uid }) => uid === enlargedBefore)) keep(asUsedNow(enlargedBefore));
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
  return { focusedCellUid, displayCells, onFocusCell, goingTo };
}
