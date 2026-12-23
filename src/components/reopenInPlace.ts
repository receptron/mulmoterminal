import { release, slotHoldsSession } from "../composables/useTerminalConnections";
import { cellSlotKey } from "./cellSlotKey";
import { reopenCell, type Cell, type GridState } from "./gridTabs";
import { isRemovingWorktree } from "./worktreeRemovals";

/** The grid with the session of `here` opened again in its place, or null when the cell keeps its terminal: it is
 *  connected to the session, or being taken down with its worktree. One still connecting by itself is opened too: it
 *  goes on with the session, which the server refuses once it is closed. */
export function reopenInPlace(state: GridState, here: Cell, cwd: string): GridState | null {
  const slot = cellSlotKey(here.id);
  if (isRemovingWorktree(slot) || slotHoldsSession(slot)) return null;
  release(slot);
  return reopenCell(state, here.uid, cwd);
}
