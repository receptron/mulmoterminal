// Brings office mode's one cell on screen: the workspace's Claude session, enlarged.
//
// It also hands the grid to the office bar's conversation list (officeChats.ts).
//
// Once per entry into the mode, and only once the workspace directory is known (it arrives with
// `/api/config`). Not a standing rule: after that the grid is the user's again, so collapsing the
// cell or enlarging another one is not fought.
import { watch, type Ref } from "vue";
import { bindOfficeGrid } from "./officeChats";
import { officeMode } from "./officeMode";
import { enterOffice, type UidTaken } from "../components/officeCell";
import { keepNextCellNumberFree } from "./freeCellNumbers";
import type { GridState } from "../components/gridTabs";

export function useOfficeCell(state: Ref<GridState>, workspace: Ref<string | null>, taken: UidTaken = () => false): void {
  // In every grid, office mode or not: this is the one place the grid hands over what `taken` asks.
  keepNextCellNumberFree(state, taken);
  bindOfficeGrid(state, workspace, taken);
  let entered = false;
  watch(
    [officeMode, workspace],
    ([on, dir]) => {
      if (!on) {
        entered = false;
        return;
      }
      if (entered || !dir) return;
      entered = true;
      state.value = enterOffice(state.value, dir, taken);
    },
    { immediate: true },
  );
}
