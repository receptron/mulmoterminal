// Which cells a SORT brought onto the screen by itself (#4072). A sorted grid reorders when a fact it
// sorts by changes (a status push, a directory priority that arrives late), and a cell that enters the
// tiled page mounts and would take the keyboard. Every other change to the screen is the user's doing
// (a page turn, a zoom, a launch, a close, a sort mode they picked), and keeps its focus as before.

/** What the screen shows, and everything a user action would change on the way. */
export interface ScreenSnapshot {
  page: number;
  zoomed: boolean;
  sortMode: string;
  claimedSession: string | null;
  /** Every cell's id in the stored order: a launch, a close or a manual move changes it. */
  cellIds: readonly string[];
  /** The cells on screen, in display order. */
  shownIds: readonly string[];
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

const userChangedScreen = (before: ScreenSnapshot, after: ScreenSnapshot): boolean =>
  before.page !== after.page ||
  before.zoomed ||
  after.zoomed ||
  before.sortMode !== after.sortMode ||
  before.claimedSession !== after.claimedSession ||
  !sameList(before.cellIds, after.cellIds);

/** The cells newly on screen when only the sort moved them; null when the screen did not change, or
 *  a user action changed it. An empty list is a reorder within the screen: nothing mounts, but the
 *  tile the user is typing in may have moved. */
export function sortReorderEntrants(before: ScreenSnapshot, after: ScreenSnapshot): string[] | null {
  if (userChangedScreen(before, after) || sameList(before.shownIds, after.shownIds)) return null;
  return after.shownIds.filter((id) => !before.shownIds.includes(id));
}
