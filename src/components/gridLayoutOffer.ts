// Which cells of the server's copy of the layout (#3427) a grid that loaded empty is offered back.
import { parseGridState, type GridState, type NewCell } from "./gridTabs";
import { activityKeyOf } from "./remoteCell";

export type OfferedCell = NewCell;

/** Read the copy the way the browser's own copy is read, then leave out what is already on screen:
 *  a cell here, or a session another tab is showing (taking it would fight that tab over it).
 *  `openKeys` name a session with its host (`activityKeyOf`); `attachedElsewhere` are this machine's
 *  bare ids, as the server reports them, so they hide only a local cell. */
export function cellsToOffer(layout: unknown, openKeys: readonly string[], attachedElsewhere: readonly string[]): OfferedCell[] {
  if (layout === null || layout === undefined) return [];
  const saved = parseGridState(JSON.stringify(layout));
  const shown = new Set([...openKeys, ...attachedElsewhere]);
  return (saved?.cells ?? [])
    .filter((cell) => {
      const key = activityKeyOf(cell);
      return key !== null && !shown.has(key);
    })
    .map(({ uid: _uid, id: _id, ...cell }) => cell);
}

export const sessionIdsOf = (state: GridState): string[] => state.cells.map((cell) => cell.session).filter((id): id is string => id !== null);
