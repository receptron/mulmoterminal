import { getCurrentScope, nextTick, watch, type EffectScope, type Ref } from "vue";
import type { Cell, GridState } from "../components/gridTabs";
import { sortAloneChangedScreen, type ScreenSnapshot } from "../components/sortAloneChangedScreen";
import { holdUntilFirstAttach, isHeldUntilAttach, releaseHeldUntilAttach, suppressAttachFocusUntilSettled } from "./sortEntrantFocus";
import { cellSlotKey } from "../components/cellSlotKey";
import { holdFocusOnNextAttach } from "./useTerminalConnections";
import { collectionTerminalClaim } from "./collectionTerminalClaim";
import { configuredRemoteHosts } from "./configuredRemoteHosts";
import { remoteHostStatus, type RemoteHostStatus } from "../components/remoteHostStatus";

const hostStatusOf = (cell: Cell): RemoteHostStatus => (cell.remoteHost ? remoteHostStatus(cell.remoteHost, configuredRemoteHosts().value) : "local");

// Moving a focused tile in the DOM blurs it, so the element is taken before the patch and given its
// focus back after. One that left the screen gets nothing: its keys must not land anywhere else. Focus
// something moved ON purpose in the same patch (a retried terminal focuses itself) is left there.
const focusWasDropped = (): boolean => document.activeElement === null || document.activeElement === document.body;
const giveFocusBack = (typing: Element | null): void => {
  if (typing instanceof HTMLElement && typing !== document.body && typing.isConnected && focusWasDropped()) typing.focus({ preventScroll: true });
};

type Screen = { state: Ref<GridState>; displayCells: Ref<Cell[]>; zoomedUid: Readonly<Ref<number | null>>; listMode: Readonly<Ref<boolean>> };

const snapshotOf = ({ state, displayCells, zoomedUid, listMode }: Screen): ScreenSnapshot => ({
  zoomedUid: zoomedUid.value,
  listMode: listMode.value,
  claimedSession: collectionTerminalClaim.value?.sessionId ?? null,
  page: state.value.page,
  sortMode: state.value.sortMode,
  storedIds: state.value.cells.map((c) => c.id),
  shownIds: displayCells.value.map((c) => c.id),
});

// A remote entrant renders no terminal until the host list answers, so its hold outlives the patch.
// The list is watched only once such a hold exists: a machine with no remote cell never asks for it.
export function useWaitingHolds(state: Ref<GridState>) {
  const scope: EffectScope | undefined = getCurrentScope();
  let watchingList = false;
  const dropGone = (): void =>
    releaseHeldUntilAttach((uid) => {
      const cell = state.value.cells.find((c) => c.uid === uid);
      return cell !== undefined && hostStatusOf(cell) !== "gone";
    });
  const watchList = (): void => {
    if (watchingList || !scope) return;
    watchingList = true;
    scope.run(() => watch(configuredRemoteHosts(), dropGone));
  };
  return (entrants: Cell[]): void => {
    const waiting = entrants.filter((c) => hostStatusOf(c) === "pending");
    waiting.forEach((c) => holdUntilFirstAttach(c.uid));
    if (waiting.length > 0) watchList();
  };
}

const onSortAloneOf =
  (displayCells: Ref<Cell[]>, selectedUid: Ref<number | null>, holdWaiting: (entrants: Cell[]) => void) =>
  (before: ScreenSnapshot): void => {
    const typing = document.activeElement;
    const shownBefore = new Set(before.shownIds);
    const entrants = displayCells.value.filter((c) => !shownBefore.has(c.id));
    // A waiting terminal already on screen can arrive inside this patch too, while the move has
    // dropped the user's focus to the body, so it is held for the patch as an entrant is.
    const waiting = typing === document.body || typing === null ? [] : displayCells.value.filter((c) => isHeldUntilAttach(c.uid));
    suppressAttachFocusUntilSettled([...entrants, ...waiting].map((c) => c.uid));
    holdWaiting(entrants);
    void nextTick(() => {
      giveFocusBack(typing);
      if (!displayCells.value.some((c) => c.uid === selectedUid.value)) selectedUid.value = null;
    });
  };

// Remote cells still waiting for their host that come on screen with the one the user goes to: each would take the keyboard
// once its host is known. A cell just added is one the user opened. With nothing else shown there is no keyboard to keep.
const broughtAlong = (before: ScreenSnapshot, shown: Cell[], picked: (number | null)[]): Cell[] => {
  const [shownBefore, storedBefore] = [new Set(before.shownIds), new Set(before.storedIds)];
  const along = shown.filter((c) => !shownBefore.has(c.id) && storedBefore.has(c.id) && !picked.includes(c.uid) && hostStatusOf(c) === "pending");
  return along.length < shown.length ? along : [];
};

// For a grid just changed under a screen that stays in front. A remote cell still waiting for its host is held until it
// attaches, whatever has focus by then: the button pressed there may be disabled, which leaves focus on the body.
// Read after the patch: a closed cell dropped in it moves others onto the page.
const keepKeyboardInFrontOf = (state: Ref<GridState>, displayCells: Ref<Cell[]>, selectedUid: Ref<number | null>) => (): void => {
  suppressAttachFocusUntilSettled(state.value.cells.map((c) => c.uid));
  void nextTick(() => {
    displayCells.value.filter((c) => hostStatusOf(c) === "pending").forEach((c) => holdFocusOnNextAttach(cellSlotKey(c.id)));
    if (!displayCells.value.some((c) => c.uid === selectedUid.value)) selectedUid.value = null;
  });
};

/** What the grid's own moves say of the patch now running: a page turned to follow a linked cell through a sort, and the
 *  cell the keyboard is on its way to. */
type GridMoves = { pageTurnedByLink?: () => boolean; goingTo?: () => number | null };

/** Keep the keyboard where the user is typing when a sort, not the user, changes what the grid shows
 *  (#4072): a terminal in a cell that patch brings onto the screen does not take focus, a moved element
 *  gets its focus back, and the keyboard selection does not stay on a cell the sort took away. When the user changes it,
 *  a remote terminal that arrives late does not take it from the one they went to (#4239).
 *  Answers what does the same for a change made under a screen in front of the grid, called right after it. */
export function useSortReorderFocus(
  state: Ref<GridState>,
  displayCells: Ref<Cell[]>,
  selectedUid: Ref<number | null>,
  zoomedUid: Readonly<Ref<number | null>>,
  listMode: Readonly<Ref<boolean>>,
  jumps: GridMoves = {},
): () => void {
  const holdWaiting = useWaitingHolds(state);
  const onSortAlone = onSortAloneOf(displayCells, selectedUid, holdWaiting);
  const screen = { state, displayCells, zoomedUid, listMode };
  watch(
    () => snapshotOf(screen),
    (after, before) => {
      if (sortAloneChangedScreen(before, after, jumps.pageTurnedByLink?.() ?? false)) onSortAlone(before);
      else holdWaiting(broughtAlong(before, displayCells.value, [after.zoomedUid, jumps.goingTo?.() ?? null]));
    },
    { flush: "pre" },
  );
  return keepKeyboardInFrontOf(state, displayCells, selectedUid);
}
