// Keeps the grid's next cell number off any a terminal connection still holds.
//
// A connection is filed under its cell's number (`cell-<uid>`) and outlives the cell's component,
// while the grid numbers its cells again from their position each time it is read from storage. So
// after the grid is read while the page stays loaded (a hot reload in development) a connection
// can be left under a number no cell has. A new cell names no session, and a view that names none
// takes over whatever connection has its number (useTerminalConnections `attach`): the new cell
// then showed an earlier session, usually as "[detached: this session is open in another window]",
// since that session's own cell had connected to it again.
//
// Nothing moves on a page that was loaded once: it holds no connection the grid does not number.
import { watch, type Ref } from "vue";
import { pastTakenUids, type UidTaken } from "../components/officeCell";
import type { GridState } from "../components/gridTabs";

export function keepNextCellNumberFree(state: Ref<GridState>, taken: UidTaken): void {
  // Synchronously, so the number is already free when the next cell is placed.
  watch(
    () => state.value.nextUid,
    () => {
      const moved = pastTakenUids(state.value, taken);
      if (moved !== state.value) state.value = moved;
    },
    { immediate: true, flush: "sync" },
  );
}
