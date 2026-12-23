// The grid's sweep for sessions without a cell gives some a cell without showing it. One of them may be a chat this page is
// starting, whose own request comes after: it is shown then, as a new cell would be (GridView.vue).
import { nextTick, type Ref } from "vue";
import { jumpTo, zoomedUid, type GridState } from "../components/gridTabs";
import { AT_THE_END } from "../components/chatPlacement";
import { isQuiet, placeUnplacedRow, type UnplacedRow } from "../components/placeUnplacedRow";
import { router } from "../router";
import { isGridScreen } from "./officeMode";
import { onScreenNow, stillOnScreen } from "./onScreen";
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
  let notShown: number[] = [];
  const inGrid = (uid: number): boolean => state.value.cells.some((cell) => cell.uid === uid);
  /** Gives a session the sweep found a cell. False when the grid is full. */
  const place = (row: UnplacedRow, fallbackCwd: string | null): boolean => {
    const placed = placeUnplacedRow(state.value, AT_THE_END, row, fallbackCwd);
    if (placed === state.value) return false;
    // One another window started is never asked for here: it is forgotten with its cell.
    if (isQuiet(row)) notShown = [...notShown.filter(inGrid), state.value.nextUid];
    state.value = placed;
    return true;
  };
  /** Shows the cell `uid` the sweep gave this chat, unless it is to stay aside. False when the cell is not the sweep's. */
  const show = (uid: number, { aside, behind }: SpawnedChatRequest): boolean => {
    if (!notShown.includes(uid)) return false;
    notShown = notShown.filter((other) => other !== uid);
    if (aside) return true;
    // The sweep kept the keyboard from it, so it is handed over here.
    if (!behind && isGridScreen(router.currentRoute.value.name)) jumpToTerminal(uid);
    else state.value = jumpTo(state.value, uid, order());
    return true;
  };
  /** The Canvas beside the cell `uid`, once it is rendered. Opening it can wait for a file to be saved: not over what the
   *  user goes to meanwhile, nor over a cell enlarged, or put back, by itself. */
  const thenCanvas = (uid: number): void => {
    const enlarged = zoomedUid(state.value);
    void nextTick(() => {
      const seen = onScreenNow();
      return grid.value?.openCanvasFor(uid, true, () => zoomedUid(state.value) === enlarged && stillOnScreen(seen));
    });
  };
  return { place, show, thenCanvas };
}
