import { nextTick } from "vue";
import { insertFor, unplacedCell, type GridState } from "./gridTabs";

/** A row of /api/sessions/unplaced, as far as placing it goes. */
export type UnplacedRow = Record<string, unknown> & { id: string };

/** Whether focus goes back to what held it before a sweep: only when every cell it added asked not to
 *  be revealed. A revealed cell is the one the user is being moved to, so its focus is wanted. */
export const keepsFocus = (reveals: readonly unknown[]): boolean => reveals.length > 0 && reveals.every((reveal) => reveal === false);

// A cell placed with `reveal: false` (#4046) still MOUNTS — the enlarged views park every cell live,
// and a tiled page renders its own — and attaching a terminal focuses it. Left alone, the next key
// the user types would go to a worker they cannot see. One sweep runs at a time (GridView), so one
// recorder per grid notes what each sweep placed and hands focus back once the new cells rendered.
export function sweepPlacement() {
  let focusBefore: Element | null = null;
  const reveals: unknown[] = [];
  return {
    place(state: GridState, afterUid: number, row: UnplacedRow, fallbackCwd: string | null): GridState {
      // The cells render after the sweep's loop, so focus is still the user's at every call.
      focusBefore = document.activeElement;
      reveals.push(row.reveal);
      const cell = unplacedCell(row.id, typeof row.cwd === "string" ? row.cwd : fallbackCwd, row.agent);
      return insertFor(row.reveal)(state, afterUid, cell);
    },
    async settle(): Promise<void> {
      const held = focusBefore;
      const keep = keepsFocus(reveals);
      reveals.length = 0;
      focusBefore = null;
      if (!keep || !(held instanceof HTMLElement)) return;
      // The new cells mount in the render this waits for, and their attach is what took focus.
      await nextTick();
      if (held.isConnected && document.activeElement !== held) held.focus();
    },
  };
}
