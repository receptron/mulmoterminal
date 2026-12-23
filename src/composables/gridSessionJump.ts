// Going to a grid cell by its SESSION, from a screen that only knows session ids (the GitHub board,
// #3172). The grid registers it while mounted, like the palette's terminal rows; with no grid there
// is nowhere to go, and the board shows the cell without a jump.
import { uidOfSlotKey } from "../components/cellSlotKey";
import { onBeforeUnmount, onMounted, shallowRef, type Ref } from "vue";
import type { LocationQueryRaw } from "vue-router";
import { router } from "../router";
import { goToGrid } from "./gridCover";
import { gridShownAtChoice } from "./officeMode";
import type { GridState } from "../components/gridTabs";
import { localCellOf } from "../components/localSessionCell";

export interface GridSessionJump {
  has: (session: string) => boolean;
  goTo: (session: string) => void;
  /** By slot key (cellSlotKey.ts), for a caller holding a terminal connection rather than a session. */
  goToSlot: (key: string) => void;
}

export const gridSessionJump = shallowRef<GridSessionJump | null>(null);

const uidOf = (state: GridState, session: string): number | null => localCellOf(state.cells, session)?.uid ?? null;

const showGrid = (query: LocationQueryRaw = {}): void => {
  gridShownAtChoice();
  void goToGrid({ path: "/terminals", query });
};

/** Go to a session's terminal by the grid's own link, which first gives a cell to a session that has none
 *  and says so when this grid cannot show it. */
export const openSessionInGrid = (session: string): void => showGrid({ session });

/** Registered by the grid. `jumpToTerminal` is the grid's own move to a cell by uid. */
export function useGridSessionJump(state: Ref<GridState>, jumpToTerminal: (uid: number) => void): void {
  const jump: GridSessionJump = {
    has: (session) => uidOf(state.value, session) !== null,
    goTo: (session) => {
      const uid = uidOf(state.value, session);
      if (uid === null) return;
      if (router.currentRoute.value.name !== "terminals") showGrid();
      jumpToTerminal(uid);
    },
    goToSlot: (key) => {
      const uid = uidOfSlotKey(state.value.cells, key);
      if (uid !== null) jumpToTerminal(uid);
    },
  };
  onMounted(() => (gridSessionJump.value = jump));
  onBeforeUnmount(() => {
    if (gridSessionJump.value === jump) gridSessionJump.value = null;
  });
}
