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
// The fourth (#4288): the tile in use stays on the page when a sort puts it on another one. It goes to that end of the page,
// and the nearest tile there that is not `wanted` is left out, so the others keep the order the sort gives them.
export interface KeptTile {
  uid: number;
  /** The most wanted last. With a full page of them, the first is left out. */
  wanted: readonly number[];
}

function leaveOneOut<T extends { uid: number }>(shown: readonly T[], fromStart: boolean, wanted: readonly number[]): T[] {
  const unwanted = shown.filter(({ uid }) => !wanted.includes(uid));
  if (unwanted.length === 0 && shown.length < PAGE_SIZE) return [...shown];
  const nearest = fromStart ? unwanted[0] : unwanted[unwanted.length - 1];
  const out = nearest?.uid ?? wanted.find((uid) => shown.some((cell) => cell.uid === uid));
  return shown.filter(({ uid }) => uid !== out);
}

function pageKeeping<T extends { uid: number }>(ordered: readonly T[], page: number, kept: KeptTile | null): T[] {
  const shown = pageSlice([...ordered], page);
  const cell = ordered.find(({ uid }) => uid === kept?.uid);
  if (!kept || !cell || shown.length === 0 || shown.includes(cell)) return shown;
  const sortedBefore = ordered.indexOf(cell) < page * PAGE_SIZE;
  const others = leaveOneOut(shown, sortedBefore, kept.wanted);
  return sortedBefore ? [cell, ...others] : [...others, cell];
}

export function cellsToDisplay<T extends { uid: number; session: string | null; remoteHost?: string | undefined }>(
  ordered: readonly T[],
  page: number,
  zoomed: boolean,
  claimedSession: string | null | undefined,
  kept: KeptTile | null = null,
): T[] {
  if (zoomed) return [...ordered];
  const shown = pageKeeping(ordered, page, kept);
  if (!claimedSession || shown.some((cell) => isLocalCellOf(cell, claimedSession))) return shown;
  const claimed = localCellOf(ordered, claimedSession);
  return claimed ? [...shown, claimed] : shown;
}
