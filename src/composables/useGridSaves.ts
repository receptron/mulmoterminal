// When the grid is saved, and what of it (#4216). What is done in this tab saves the whole grid. What the server says of a
// cell changes that cell alone: this tab's copy of the others can be older than what another tab has stored.
import { onBeforeUnmount, watch, type Ref } from "vue";
import { cellSlotKey } from "../components/cellSlotKey";
import { setCwd, setSession, type Cell, type GridState } from "../components/gridTabs";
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
  const answer = (cell: Cell, session: string | null, cwd: string | null): void => {
    const answered = setSession(state.value, cell.uid, session);
    const next = cwd === null ? answered : setCwd(answered, cell.uid, cwd);
    const now = next.cells.find(({ uid }) => uid === cell.uid);
    if (now) changeOneCell(cell, now, () => (state.value = next));
  };
  // A slot whose cell is not on screen is answered all the same, and with another id when a shell was relaunched.
  const offSlotSession = onSlotSession((slotKey, id, runsIn) => {
    const cell = state.value.cells.find((candidate) => cellSlotKey(candidate.id) === slotKey);
    if (!cell) return;
    const cwd = runsIn ?? cell.cwd;
    if (cell.session !== id || cell.cwd !== cwd || cell.opened || cell.autoStart) answer(cell, id, cwd);
  });
  onBeforeUnmount(offSlotSession);
  // Cells started in place of one the server closed. Nobody here asked for them, so what they say of themselves is saved alone too.
  const startedForClose = new Set<number>();
  const saidByCell = (uid: number, session: (cell: Cell) => string | null, cwd: string | null, change: () => GridState): void => {
    const cell = startedForClose.has(uid) ? state.value.cells.find((candidate) => candidate.uid === uid) : undefined;
    if (!cell) state.value = change();
    else if (change() !== state.value) answer(cell, session(cell), cwd);
  };
  return {
    /** `drop` takes the cell out of the grid, for a close the server told of. */
    dropForClose: (cell: Cell, drop: (cell: Cell) => void): void => {
      const before = new Set(state.value.cells.map(({ uid }) => uid));
      changeOneCell(cell, null, () => drop(cell));
      state.value.cells.filter(({ uid, autoStart }) => autoStart && !before.has(uid)).forEach(({ uid }) => startedForClose.add(uid));
    },
    /** A cell on screen has its session, or the directory the server runs it in. */
    onSession: (uid: number, id: string): void =>
      saidByCell(
        uid,
        () => id,
        null,
        () => setSession(state.value, uid, id),
      ),
    onCwd: (uid: number, cwd: string): void =>
      saidByCell(
        uid,
        ({ session }) => session,
        cwd,
        () => setCwd(state.value, uid, cwd),
      ),
    /** The server has answered for a cell that keeps its session and is not opening it any more. */
    answered: (cell: Cell): void => answer(cell, cell.session, cell.cwd),
  };
}
