import { nextTick } from "vue";

// Cells a sort the user did not ask for just brought onto the screen (#4072): a terminal attaching
// inside one before the patch settles leaves the keyboard alone. Named by the grid tile's uid, which
// the host sits under, since a command cell's slot key is made at mount and nobody outside can name it.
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
// answered renders nothing until it does) keeps its hold until that terminal attaches (#4097). Whether
// the user wants it is read AT that attach, not from events before it: the cell being the enlarged one
// then (an enlarged cell takes the keyboard whoever enlarged it, as a mounted one does on main), or a
// standing focus request (attachFocusRequest.ts). A click elsewhere, a page turn, a background cell,
// editing the cell's own note do not count. A gone host drops the hold.
const heldUntilAttach = new Set<number>();
let enlargedUid: () => number | null = () => null;
/** Where the grid's enlarged cell is read from at attach time; reset when the grid goes. */
export function readEnlargedUidFrom(source: () => number | null): void {
  enlargedUid = source;
}
export function holdUntilFirstAttach(uid: number): void {
  heldUntilAttach.add(uid);
}
export function releaseHeldUntilAttach(keep: (uid: number) => boolean): void {
  [...heldUntilAttach].filter((uid) => !keep(uid)).forEach((uid) => heldUntilAttach.delete(uid));
}

const tileUidOf = (host: HTMLElement): number | null => {
  const uid = host.closest<HTMLElement>("[data-uid]")?.dataset.uid;
  return uid === undefined ? null : Number(uid);
};

/** Whether this attach may take the keyboard; consumes a hold that was waiting for it. */
export const attachMayTakeFocus = (host: HTMLElement): boolean => {
  const uid = tileUidOf(host);
  if (uid === null) return true;
  const waitingAndNotAsked = heldUntilAttach.delete(uid) && enlargedUid() !== uid;
  return !waitingAndNotAsked && !sortEntrantUids.has(uid);
};
