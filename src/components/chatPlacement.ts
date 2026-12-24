import type { SpawnedChatRequest } from "../composables/useSpawnedChat";
import { release, slotHoldsSession } from "../composables/useTerminalConnections";
import { cellSlotKey } from "./cellSlotKey";
import { openedNow } from "./cellOpening";
import { insertCellAfter, insertCellUnrevealed, openedByUser, reopenCell, sessionCell, type Cell, type GridState, type NewCell } from "./gridTabs";
import { localCellOf } from "./localSessionCell";
import { activityKeyOf } from "./remoteCell";
import { isRemovingWorktree } from "./worktreeRemovals";

/** The grid with the session of `here` opened again in its place, or as it is when the cell keeps its terminal: it is
 *  connected to the session, or being taken down with its worktree. One still connecting by itself is opened too: it
 *  goes on with the session, which the server refuses once it is closed. */
function reopenInPlace(state: GridState, here: Cell, cwd: string | null, open = openedByUser): GridState {
  const slot = cellSlotKey(here.id);
  if (isRemovingWorktree(slot) || slotHoldsSession(slot)) return state;
  release(slot);
  return reopenCell(state, here.uid, cwd, open);
}

/** `next`, with the enlarged cell and the page of `state`. A cell opened again where it was enlarged stays so. */
const leavingTheView = (state: GridState, next: GridState, here: Cell): GridState =>
  state.expanded === here.uid ? next : { ...next, page: state.page, expanded: state.expanded };

/** For a cell whose terminal starts only when the user goes to it. It is not opening the session then: a close since wins,
 *  and an earlier one the server took back when it found the session. */
const openedAside = (cell: NewCell): NewCell => ({ ...openedNow(cell), opened: false });

export const AT_THE_END = -1; // no cell has this uid

/** The grid with a cell for the chat, or null when it is full. A new cell, and one opened again, takes `state.nextUid`.
 *  One placed `aside` leaves the enlarged cell and the page. `spawnCwd` is where the server spawns a chat; the cell adopts what the terminal reports anyway. */
export function withChat(state: GridState, { id, agent, resumedIn, aside }: SpawnedChatRequest, spawnCwd: string | null): GridState | null {
  const here = localCellOf(state.cells, id);
  if (here) {
    if (resumedIn === undefined) return state;
    if (!aside) return reopenInPlace(state, here, resumedIn);
    return leavingTheView(state, reopenInPlace(state, here, resumedIn, openedAside), here);
  }
  const cell = sessionCell(id, resumedIn ?? spawnCwd, agent);
  const insert = aside ? insertCellUnrevealed : insertCellAfter;
  const open = aside ? openedAside : openedByUser;
  const next = insert(state, AT_THE_END, resumedIn === undefined ? cell : open(cell));
  return next === state ? null : next;
}

/** The cell that has the session of `cell`: the same id on the same host. */
const cellSharing = (cells: readonly Cell[], cell: NewCell): Cell | undefined => {
  const key = activityKeyOf(cell);
  return key === null ? undefined : cells.find((candidate) => activityKeyOf(candidate) === key);
};

type Placed = { grid: GridState; uid: number };

const added = (state: GridState, afterUid: number, cell: NewCell): Placed | null => {
  const grid = insertCellAfter(state, afterUid, cell);
  return grid === state ? null : { grid, uid: state.nextUid };
};

const goingWithItsWorktree = (cell: Cell): boolean => isRemovingWorktree(cellSlotKey(cell.id));

const reopened = (state: GridState, here: Cell, cwd: string | null): Placed => {
  const grid = reopenInPlace(state, here, cwd);
  return { grid, uid: grid === state ? here.uid : state.nextUid };
};

/** The grid with `cell` after `afterUid`, and the cell to show in it. A session has one cell, so one that has a cell here
 *  goes on in that: two take the session from each other. Null when there is no room, or when the cell it has is being
 *  removed with its worktree: showing that one would connect it again. */
export function withCell(state: GridState, afterUid: number, cell: NewCell): Placed | null {
  const here = cellSharing(state.cells, cell);
  if (!here) return added(state, afterUid, openedByUser(cell));
  return goingWithItsWorktree(here) ? null : reopened(state, here, cell.cwd);
}

/** The same behind an enlarged cell, which stays, with the page. Every cell is mounted there, so this one starts unseen:
 *  on a page of tiles not shown it would not. */
export function withCellBehind(state: GridState, afterUid: number, cell: NewCell): Placed | null {
  const placed = withCell(state, afterUid, cell);
  if (!placed) return null;
  const here = cellSharing(state.cells, cell);
  const grid = here ? leavingTheView(state, placed.grid, here) : { ...placed.grid, page: state.page, expanded: state.expanded };
  return { ...placed, grid };
}

/** The same for a cell of a stored layout, which is not the user opening its session: one here is left as it is. */
export function withRestoredCell(state: GridState, afterUid: number, cell: NewCell): Placed | null {
  const here = cellSharing(state.cells, cell);
  if (!here) return added(state, afterUid, openedNow(cell));
  return goingWithItsWorktree(here) ? null : { grid: state, uid: here.uid };
}
