// Whether a SORT changed what the grid shows by itself (#4072). A sorted grid reorders when a fact it
// sorts by changes (a status push, a directory priority that arrives late); a cell brought onto the
// tiled page then mounts and would take the keyboard, and a moved tile loses it. Every change this
// sees alongside the reorder is the user's (a page turn, a zoom, a view mode, picking a sort, a
// collection tab, a launch, a close, a manual move), and keeps its focus behaviour.

/** What the screen shows, and everything a user action would change on the way. */
export interface ScreenSnapshot {
  page: number;
  zoomedUid: number | null;
  listMode: boolean;
  sortMode: string;
  claimedSession: string | null;
  /** Every cell in the stored order, as its id and what it runs: inserting or removing a cell, moving
   *  one by hand, or starting a shell, launcher or script in a cell's own launch form changes it. */
  storedCells: readonly string[];
  /** The cells on screen, in display order. */
  shownIds: readonly string[];
}

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

const userChangedScreen = (before: ScreenSnapshot, after: ScreenSnapshot): boolean =>
  before.page !== after.page ||
  before.zoomedUid !== after.zoomedUid ||
  before.listMode !== after.listMode ||
  before.sortMode !== after.sortMode ||
  before.claimedSession !== after.claimedSession ||
  !sameList(before.storedCells, after.storedCells);

/** True when the cells on screen changed or moved, and nothing the user does changed with them. */
export const sortAloneChangedScreen = (before: ScreenSnapshot, after: ScreenSnapshot): boolean =>
  !userChangedScreen(before, after) && !sameList(before.shownIds, after.shownIds);
