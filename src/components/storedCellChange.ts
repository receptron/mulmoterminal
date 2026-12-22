// One cell changed in the stored layout, and nothing else of it (#4216). For what the server says of a cell nobody is
// using here: a save of this tab's whole grid would put its own old copy over a session another tab has opened since.
import type { SaveMemory } from "./gridLayoutToWrite";
import type { Cell, GridState } from "./gridTabs";
import { activityKeyOf } from "./remoteCell";

const moved = (sessions: ReadonlySet<string>, from: string | null, to: string | null): Set<string> => {
  const rest = [...sessions].filter((session) => session !== from);
  return new Set(to === null ? rest : [...rest, to]);
};

/** `stored` and `memory` once this tab's `cell` has gone (`now` null) or changed to `now`. The stored cell is known by its
 *  id: one with another id is another tab's, whichever session it holds. */
export function changeStoredCell(stored: GridState, memory: SaveMemory, cell: Cell, now: Cell | null): { layout: GridState; memory: SaveMemory } {
  const was = activityKeyOf(cell);
  const isIt = (other: Cell): boolean => other.id === cell.id && activityKeyOf(other) === was;
  const cells = stored.cells.flatMap((other) => {
    if (!isIt(other)) return [other];
    return now === null ? [] : [{ ...other, session: now.session }];
  });
  const to = now !== null && stored.cells.some(isIt) ? activityKeyOf(now) : null;
  return {
    layout: { ...stored, cells },
    memory: { ...memory, lastStored: moved(memory.lastStored, was, to), mineBefore: moved(memory.mineBefore, was, to) },
  };
}
