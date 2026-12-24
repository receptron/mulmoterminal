import { nextTick } from "vue";

// Cells a sort the user did not ask for just brought onto the screen (#4072): a terminal attaching
// inside one before the patch settles leaves the keyboard alone. Named by the grid tile's uid, which
// the host sits under, so one rule covers every kind of cell.
// A flush can run the grid's watcher twice before an entrant mounts (its own setup reports a status
// that reorders again), so entrants ACCUMULATE until the patch settles and are cleared once.
let sortEntrantUids = new Set<number>();
let clearQueued = false;

export function suppressAttachFocusUntilSettled(uids: Iterable<number>): void {
  [...uids].forEach((uid) => sortEntrantUids.add(uid));
  if (clearQueued) return;
  clearQueued = true;
  void nextTick(() => {
    sortEntrantUids = new Set();
    clearQueued = false;
  });
}

// An entrant whose terminal cannot mount within the patch (a remote cell whose host list has not
// answered renders nothing until it does) keeps its hold until that terminal attaches (#4097). That
// late terminal takes the keyboard only if nothing else has it. Trying to read whether the user asked
// for it (an enlarged cell, a jump made before it existed) was dropped after review kept finding ways
// for those signals to be stale; a jump to a cell still loading leaves the keyboard where it visibly is.
const heldUntilAttach = new Set<number>();
export function holdUntilFirstAttach(uid: number): void {
  heldUntilAttach.add(uid);
}
export const isHeldUntilAttach = (uid: number): boolean => heldUntilAttach.has(uid);
export function releaseHeldUntilAttach(keep: (uid: number) => boolean): void {
  [...heldUntilAttach].filter((uid) => !keep(uid)).forEach((uid) => heldUntilAttach.delete(uid));
}

export const tileUidOf = (host: Element): number | null => {
  const uid = host.closest<HTMLElement>("[data-uid]")?.dataset.uid;
  return uid === undefined ? null : Number(uid);
};

/** Whether the user has the keyboard somewhere that is not the tile `uid`. */
export const keyboardOutsideTile = (uid: number): boolean => {
  const focused = document.activeElement;
  return focused !== null && focused !== document.body && tileUidOf(focused) !== uid;
};

// The cell enlarged because the one before it closed. It can take the keyboard long after that, once its session has
// answered or its animation is over, and the user may have gone to type somewhere else by then.
let enlargedByClose: number | null = null;
export const noteEnlargedByClose = (uid: number | null): void => {
  enlargedByClose = uid;
};
/** Asked for the enlarged cell right before it takes the keyboard later than the patch that enlarged it. */
export const enlargedMayStillTakeFocus = (uid: number | null): boolean => uid === null || uid !== enlargedByClose || !keyboardOutsideTile(uid);

/** Asked for a cell that has just become the enlarged one, in the patch that made it so. */
export const enlargedMayTakeFocus = (uid: number | null): boolean => uid === null || !sortEntrantUids.has(uid);

export const attachMayTakeFocus = (host: HTMLElement): boolean => {
  const uid = tileUidOf(host);
  if (uid === null) return true;
  const keyboardElsewhere = document.activeElement !== null && document.activeElement !== document.body;
  const waitingAndInUse = heldUntilAttach.delete(uid) && keyboardElsewhere;
  return !waitingAndInUse && !sortEntrantUids.has(uid);
};
