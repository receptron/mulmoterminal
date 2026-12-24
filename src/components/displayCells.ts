import { PAGE_SIZE, pageSlice } from "./gridTabs";
import { isLocalCellOf, localCellOf } from "./localSessionCell";

// Which cells the grid actually renders.
//
// Two rules, and they used to be one line in GridView: while a cell is ENLARGED the whole ordered
// list is rendered (the filmstrip and the roster line every tab's terminal up, live); otherwise it
// is the page on screen, at most nine (`docs/grid-view-modes.md`, fact 3).
//
// The third is new (#2001). A chat started from a collection is an ordinary cell, and the pane
// under the collection shows it by having the grid TELEPORT that cell into it — which a cell that
// is not rendered cannot do. So the claimed one is rendered wherever it sits in the paging;
// appended rather than substituted, because the page is what the user arranged and the extra cell
// is invisible behind the overlay that asked for it.
//
// The fourth (#4288): the tile in use, `keptUid`, stays on the page when a sort puts it on another one. It takes the place of
// the tile at that end of the page, so the others stay where the sort has them.
function pageKeeping<T extends { uid: number }>(ordered: readonly T[], page: number, keptUid: number | null): T[] {
  const shown = pageSlice([...ordered], page);
  const kept = ordered.find(({ uid }) => uid === keptUid);
  if (!kept || shown.length === 0 || shown.includes(kept)) return shown;
  return ordered.indexOf(kept) < page * PAGE_SIZE ? [kept, ...shown.slice(1)] : [...shown.slice(0, -1), kept];
}

export function cellsToDisplay<T extends { uid: number; session: string | null; remoteHost?: string | undefined }>(
  ordered: readonly T[],
  page: number,
  zoomed: boolean,
  claimedSession: string | null | undefined,
  keptUid: number | null = null,
): T[] {
  if (zoomed) return [...ordered];
  const shown = pageKeeping(ordered, page, keptUid);
  if (!claimedSession || shown.some((cell) => isLocalCellOf(cell, claimedSession))) return shown;
  const claimed = localCellOf(ordered, claimedSession);
  return claimed ? [...shown, claimed] : shown;
}
