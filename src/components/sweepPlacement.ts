import { nextTick } from "vue";
import { insertFor, unplacedCell, type GridState } from "./gridTabs";
import { cellSlotKey } from "./cellSlotKey";
import { holdFocusOnNextAttach, releaseAttachFocusHold } from "../composables/useTerminalConnections";

/** A row of /api/sessions/unplaced, as far as placing it goes. */
export type UnplacedRow = Record<string, unknown> & { id: string };

// A cell placed with `reveal: false` (#4046) still MOUNTS — the enlarged views park every cell live,
// and a tiled page renders its own — and attaching a terminal focuses it, which would hand the next
// key the user types to a worker they cannot see. So each such cell's terminal is told, before it
// renders, not to take focus on that attach; focus never moves, rather than being handed back after.
// One sweep runs at a time (GridView), so one recorder per grid serves every sweep.
export function sweepPlacement() {
  const held: string[] = [];
  return {
    place(state: GridState, afterUid: number, row: UnplacedRow, fallbackCwd: string | null): GridState {
      const cell = unplacedCell(row.id, typeof row.cwd === "string" ? row.cwd : fallbackCwd, row.agent);
      const placed = insertFor(row.reveal)(state, afterUid, cell);
      // insertCellAfter gives the new cell `state.nextUid`; a full grid adds none, so holds nothing.
      const added = placed.cells.find((candidate) => candidate.uid === state.nextUid);
      if (row.reveal === false && added) {
        const key = cellSlotKey(added.id);
        holdFocusOnNextAttach(key);
        held.push(key);
      }
      return placed;
    },
    // After the render the sweep's cells mount in: a hold its cell did not use (a tiled page not on
    // screen) is dropped, so turning to that page later behaves as any page turn does.
    async settle(): Promise<void> {
      const keys = held.splice(0);
      if (keys.length === 0) return;
      await nextTick();
      keys.forEach(releaseAttachFocusHold);
    },
  };
}
