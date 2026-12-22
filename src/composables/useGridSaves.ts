// When the grid is saved, and what of it (#4216). What is done in this tab saves the whole grid. What the server says of a
// cell changes that cell alone: this tab's copy of the others can be older than what another tab has stored.
import { onBeforeUnmount, watch, type Ref } from "vue";
import { cellSlotKey } from "../components/cellSlotKey";
import { setSession, type Cell, type GridState } from "../components/gridTabs";
import { saveCellChange, saveGridState } from "./gridLayoutMirror";
import { onSlotSession } from "./slotAnnouncements";

export function useGridSaves(state: Ref<GridState>) {
  let lastSeen = state.value;
  let savedAlready: GridState | null = null;
  watch(
    state,
    () => {
      if (state.value !== savedAlready) saveGridState(state.value);
      savedAlready = null;
      lastSeen = state.value;
    },
    { deep: true },
  );
  const changeOneCell = (cell: Cell, now: Cell | null, change: () => void): void => {
    const isUnsaved = state.value !== lastSeen && state.value !== savedAlready;
    change();
    const isSaved = saveCellChange(cell, now, state.value) && !isUnsaved;
    savedAlready = isSaved ? state.value : null;
  };
  const answer = (cell: Cell, session: string | null): void =>
    changeOneCell(cell, { ...cell, session }, () => (state.value = setSession(state.value, cell.uid, session)));
  // A slot whose cell is not on screen is answered all the same, and with another id when a shell was relaunched.
  const offSlotSession = onSlotSession((slotKey, id) => {
    const cell = state.value.cells.find((candidate) => cellSlotKey(candidate.id) === slotKey);
    if (cell && (cell.session !== id || cell.opened || cell.autoStart)) answer(cell, id);
  });
  onBeforeUnmount(offSlotSession);
  return {
    /** `drop` takes the cell out of the grid, for a close the server told of. */
    dropForClose: (cell: Cell, drop: (cell: Cell) => void): void => changeOneCell(cell, null, () => drop(cell)),
    /** The server has answered for a cell that keeps its session and is not opening it any more. */
    answered: (cell: Cell): void => answer(cell, cell.session),
  };
}
