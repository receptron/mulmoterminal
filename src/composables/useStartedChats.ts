// The grid's sweep for sessions without a cell gives some a cell without showing it. One of them may be a chat this page is
// starting, whose own request comes after: it is shown then, as a new cell would be (GridView.vue).
import { nextTick, type Ref } from "vue";
import { jumpTo, zoomedUid, type GridState } from "../components/gridTabs";
import { AT_THE_END } from "../components/chatPlacement";
import { localCellOf } from "../components/localSessionCell";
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
  { jumpToTerminal, goingTo }: { jumpToTerminal: (uid: number) => void; goingTo: (uid: number) => void },
  grid: Readonly<Ref<Canvases | null>>,
  inManualOrder: Readonly<Ref<boolean>>,
  /** The server started the session of a cell anew. */
  runsAgain: (session: string) => void,
) {
  let notShown: number[] = [];
  const inGrid = (uid: number): boolean => state.value.cells.some((cell) => cell.uid === uid);
  /** Gives a session the sweep found a cell. False when the grid is full. */
  const place = (row: UnplacedRow, fallbackCwd: string | null): boolean => {
    const placed = placeUnplacedRow(state.value, AT_THE_END, row, fallbackCwd);
    if (placed === state.value) return false;
    // One another window started is never asked for here: it is forgotten with its cell.
    if (isQuiet(row)) notShown = [...notShown.filter(inGrid), state.value.nextUid];
    // The page `placed` names is the one in manual order. Sorted, it holds other cells, which nobody asked to see.
    state.value = inManualOrder.value ? placed : { ...placed, page: state.value.page };
    return true;
  };
  /** Gives each session the sweep found a cell, but those `closed` since. Whether all it placed are to stay quiet; null when
   *  it placed none. */
  const placeAll = (rows: readonly UnplacedRow[], closed: ReadonlySet<string>, fallbackCwd: string | null): "quiet" | "shown" | null => {
    const added: UnplacedRow[] = [];
    let isFull = false;
    for (const row of rows) {
      // Already here: the server clears the mark when a cell attaches, but this tab may still be holding a cell whose attach
      // has not landed yet, and adopting twice would give one session two cells fighting over the same socket.
      if (closed.has(row.id)) continue;
      if (localCellOf(state.value.cells, row.id)) {
        runsAgain(row.id);
        continue;
      }
      // A full grid takes no more. The rest keep their mark, which only an attach clears, so the next load with room has them.
      isFull ||= !place(row, fallbackCwd);
      if (!isFull) added.push(row);
    }
    if (added.length === 0) return null;
    return added.every(isQuiet) ? "quiet" : "shown";
  };
  /** Shows the cell `uid` the sweep gave this chat, unless it is to stay aside. False when the cell is not the sweep's. */
  const show = (uid: number, { aside, behind }: SpawnedChatRequest): boolean => {
    if (!notShown.includes(uid)) return false;
    notShown = notShown.filter((other) => other !== uid);
    if (aside) return true;
    // The sweep kept the keyboard from it, so it is handed over here.
    if (!behind && isGridScreen(router.currentRoute.value.name)) jumpToTerminal(uid);
    else {
      state.value = jumpTo(state.value, uid, order());
      goingTo(uid);
    }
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
  return { placeAll, show, thenCanvas };
}
