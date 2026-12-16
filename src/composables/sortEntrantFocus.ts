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

const tileUidOf = (host: HTMLElement): number | null => {
  const uid = host.closest<HTMLElement>("[data-uid]")?.dataset.uid;
  return uid === undefined ? null : Number(uid);
};

export const attachMayTakeFocus = (host: HTMLElement): boolean => {
  const uid = tileUidOf(host);
  return uid === null || !sortEntrantUids.has(uid);
};
