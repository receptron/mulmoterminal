// The grid's sweep for sessions without a cell gives some a cell without showing it. One of them may be a chat this page is
// starting, whose own request comes after: it is shown then, as a new cell would be (GridView.vue).
import { nextTick, type Ref } from "vue";
import { jumpTo, zoomedUid, type GridState } from "../components/gridTabs";
import { AT_THE_END } from "../components/chatPlacement";
import { placeUnplacedRow, type UnplacedRow } from "../components/placeUnplacedRow";
import { router } from "../router";
import { isGridScreen } from "./officeMode";
import type { SpawnedChatRequest } from "./useSpawnedChat";

interface Canvases {
  openCanvasFor: (uid: number, enlarge: boolean, stillWanted: () => boolean) => unknown;
}

/** `order` is the on-screen order as uids. */
export function useStartedChats(
  state: Ref<GridState>,
  order: () => readonly number[],
  { jumpToTerminal }: { jumpToTerminal: (uid: number) => void },
  grid: Readonly<Ref<Canvases | null>>,
) {
  const notShown = new Set<string>();
  /** The grid with a cell for a session the sweep found, or the same grid when it is full. */
  const place = (row: UnplacedRow, fallbackCwd: string | null): GridState => {
    const placed = placeUnplacedRow(state.value, AT_THE_END, row, fallbackCwd);
    if (placed !== state.value && row.reveal === false) notShown.add(row.id);
    return placed;
  };
  /** Shows the cell `uid` the sweep gave this chat, unless it is to stay aside. False when the cell is not the sweep's. */
  const show = (uid: number, { id, aside, behind }: SpawnedChatRequest): boolean => {
    if (!notShown.delete(id)) return false;
    if (aside) return true;
    // The sweep kept the keyboard from it, so it is handed over here.
    if (!behind && isGridScreen(router.currentRoute.value.name)) jumpToTerminal(uid);
    else state.value = jumpTo(state.value, uid, order());
    return true;
  };
  /** The Canvas beside the cell `uid`, once it is rendered. Opening it can wait for a file to be saved: not over a cell
   *  enlarged, or put back, meanwhile. */
  const thenCanvas = (uid: number): void => {
    const enlarged = zoomedUid(state.value);
    void nextTick(() => grid.value?.openCanvasFor(uid, true, () => zoomedUid(state.value) === enlarged));
  };
  return { place, show, thenCanvas };
}
