// Whether a SORT changed what the grid shows by itself (#4072). A sorted grid reorders when a fact it
// sorts by changes (a status push, a directory priority that arrives late); a cell brought onto the
// tiled page then mounts and would take the keyboard, and a moved tile loses it. The changes below are
// the user's (a page turn, a zoom, a view mode, picking a sort, a collection tab) and keep their focus
// behaviour. So does the cell a user adds, but not the others that one, a close or a manual move brings
// onto the page (`broughtByOthers`). Anything else riding along, such as a launch
// inside a cell already on screen, is not ruled out here: a cell ENTERING the screen is held, and so is
// one already on it whose terminal an earlier sort left waiting for its host list (#4097).

import { pageCount } from "./gridTabs";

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

const userChangedView = (before: ScreenSnapshot, after: ScreenSnapshot, pageTurnedBySort: boolean): boolean =>
  (before.page !== after.page && !pageTurnedBySort) ||
  before.zoomedUid !== after.zoomedUid ||
  before.listMode !== after.listMode ||
  before.sortMode !== after.sortMode ||
  before.claimedSession !== after.claimedSession;

/** True when the cells on screen changed or moved, and nothing the user does changed with them.
 *  `pageTurnedBySort`: the page changed too, but only to keep a cell on screen through this same reorder. */
export const sortAloneChangedScreen = (before: ScreenSnapshot, after: ScreenSnapshot, pageTurnedBySort = false): boolean =>
  !userChangedView(before, after, pageTurnedBySort) && sameList(before.storedIds, after.storedIds) && !sameList(before.shownIds, after.shownIds);

// Closing the last cell of the last page turns to the page before, which nobody asked for either.
const lastPageGone = (before: ScreenSnapshot, after: ScreenSnapshot): boolean => {
  const last = pageCount(after.storedIds.length) - 1;
  return before.page > last && after.page === last;
};

/** The cells already in the grid that come on screen with a cell added or gone, in a view that stayed: nobody asked to see
 *  them, so their terminals leave the keyboard alone (#4288). After a close, one of them may take it only when nothing has it
 *  (`keyboardStays` false), as when the terminal in use is the one closed. */
export const broughtByOthers = (before: ScreenSnapshot, after: ScreenSnapshot, keyboardStays: boolean): string[] => {
  const stored = new Set(before.storedIds);
  const added = after.storedIds.some((id) => !stored.has(id));
  if (userChangedView(before, after, lastPageGone(before, after)) || !(added || keyboardStays)) return [];
  return after.shownIds.filter((id) => stored.has(id) && !before.shownIds.includes(id));
};
