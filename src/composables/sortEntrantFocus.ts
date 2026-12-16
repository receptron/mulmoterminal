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
// answered renders nothing until it does) keeps its hold until that terminal attaches. The grid drops
// it sooner when the user changes the screen, the user selects the cell, or its host is gone
// (#4097); a focus asked for before the attach overrides it in useTerminalConnections.
const heldUntilAttach = new Set<number>();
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
  const heldForThisAttach = heldUntilAttach.delete(uid);
  return !heldForThisAttach && !sortEntrantUids.has(uid);
};
