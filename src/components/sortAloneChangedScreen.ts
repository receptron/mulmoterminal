// Whether a SORT changed what the grid shows by itself (#4072). A sorted grid reorders when a fact it
// sorts by changes (a status push, a directory priority that arrives late); a cell brought onto the
// tiled page then mounts and would take the keyboard, and a moved tile loses it. The changes below are
// the user's (a page turn, a zoom, a view mode, picking a sort, a collection tab, an inserted or removed
// cell, a manual move) and keep their focus behaviour. Anything else riding along, such as a launch
// inside a cell already on screen, is not ruled out here: only a cell ENTERING the screen is held.

/** What the screen shows, and everything a user action would change on the way. */
export interface ScreenSnapshot {
  page: number;
  zoomedUid: number | null;
  listMode: boolean;
  sortMode: string;
  claimedSession: string | null;
  /** Every cell's id in the stored order: inserting or removing a cell, or moving one by hand, changes it.
   *  What a cell runs is left out on purpose: a session id the server reports late changes it too. */
  storedIds: readonly string[];
  /** The cells on screen, in display order. */
  shownIds: readonly string[];
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

/** True when something only the user changes (page, zoom, view mode, sort mode, claim, the stored cells) changed. */
export const userChangedScreen = (before: ScreenSnapshot, after: ScreenSnapshot): boolean =>
  before.page !== after.page ||
  before.zoomedUid !== after.zoomedUid ||
  before.listMode !== after.listMode ||
  before.sortMode !== after.sortMode ||
  before.claimedSession !== after.claimedSession ||
  !sameList(before.storedIds, after.storedIds);

/** True when the cells on screen changed or moved, and nothing the user does changed with them. */
export const sortAloneChangedScreen = (before: ScreenSnapshot, after: ScreenSnapshot): boolean =>
  !userChangedScreen(before, after) && !sameList(before.shownIds, after.shownIds);
