import type { Ref } from "vue";
import type { SpawnedChatRequest } from "../composables/useSpawnedChat";
import { suppressAttachFocusUntilSettled } from "../composables/sortEntrantFocus";
import { release, slotHoldsSession } from "../composables/useTerminalConnections";
import { cellSlotKey } from "./cellSlotKey";
import { insertCellAfter, openedByUser, reopenCell, sessionCell, type Cell, type GridState } from "./gridTabs";
import { localCellOf } from "./localSessionCell";
import { isRemovingWorktree } from "./worktreeRemovals";

/** The grid with the session of `here` opened again in its place, or as it is when the cell keeps its terminal: it is
 *  connected to the session, or being taken down with its worktree. One still connecting by itself is opened too: it
 *  goes on with the session, which the server refuses once it is closed. */
function reopenInPlace(state: GridState, here: Cell, cwd: string): GridState {
  const slot = cellSlotKey(here.id);
  if (isRemovingWorktree(slot) || slotHoldsSession(slot)) return state;
  release(slot);
  return reopenCell(state, here.uid, cwd);
}

const AT_THE_END = -1; // no cell has this uid

/** The grid with a cell for the chat, or null when it is full. A new cell, and one opened again, takes `state.nextUid`.
 *  `spawnCwd` is where the server spawns a chat; the cell adopts what the terminal reports anyway. */
export function withChat(state: GridState, { id, agent, resumedIn }: SpawnedChatRequest, spawnCwd: string | null): GridState | null {
  const here = localCellOf(state.cells, id);
  if (here) return resumedIn === undefined ? state : reopenInPlace(state, here, resumedIn);
  const cell = sessionCell(id, resumedIn ?? spawnCwd, agent);
  const next = insertCellAfter(state, AT_THE_END, resumedIn === undefined ? cell : openedByUser(cell));
  return next === state ? null : next;
}

/** For a grid just changed under a screen that stays in front: no cell the change shows takes the keyboard, and the
 *  selection goes when its cell left the page, as when the user turns it. */
export function keepKeyboardInFront(cells: readonly Cell[], shown: readonly Cell[], selected: Ref<number | null>): void {
  suppressAttachFocusUntilSettled(cells.map((cell) => cell.uid));
  if (!shown.some((cell) => cell.uid === selected.value)) selected.value = null;
}
