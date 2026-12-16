import { getCurrentScope, nextTick, watch, type EffectScope, type Ref } from "vue";
import type { Cell, GridState } from "../components/gridTabs";
import { sortAloneChangedScreen, userChangedScreen, type ScreenSnapshot } from "../components/sortAloneChangedScreen";
import { holdUntilFirstAttach, releaseHeldUntilAttach, suppressAttachFocusUntilSettled } from "./sortEntrantFocus";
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
function useWaitingHolds(state: Ref<GridState>) {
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

/** Keep the keyboard where the user is typing when a sort, not the user, changes what the grid shows
 *  (#4072): a terminal in a cell that patch brings onto the screen does not take focus, a moved element
 *  gets its focus back, and the keyboard selection does not stay on a cell the sort took away. */
export function useSortReorderFocus(
  state: Ref<GridState>,
  displayCells: Ref<Cell[]>,
  selectedUid: Ref<number | null>,
  zoomedUid: Readonly<Ref<number | null>>,
  listMode: Readonly<Ref<boolean>>,
): void {
  const holdWaiting = useWaitingHolds(state);
  const onSortAlone = (before: ScreenSnapshot): void => {
    const typing = document.activeElement;
    const shownBefore = new Set(before.shownIds);
    const entrants = displayCells.value.filter((c) => !shownBefore.has(c.id));
    suppressAttachFocusUntilSettled(entrants.map((c) => c.uid));
    holdWaiting(entrants);
    void nextTick(() => {
      giveFocusBack(typing);
      if (!displayCells.value.some((c) => c.uid === selectedUid.value)) selectedUid.value = null;
    });
  };
  const screen = { state, displayCells, zoomedUid, listMode };
  // The getter re-runs on any change it reads (a status update replaces the state), so each branch
  // asks what actually changed. A change only the user makes means no waiting hold survives it.
  const onScreenChange = (after: ScreenSnapshot, before: ScreenSnapshot): void => {
    if (sortAloneChangedScreen(before, after)) onSortAlone(before);
    else if (userChangedScreen(before, after)) releaseHeldUntilAttach(() => false);
  };
  watch(() => snapshotOf(screen), onScreenChange, { flush: "pre" });
  // Selecting the cell is taking it over: its terminal may have the keyboard when it arrives.
  watch(selectedUid, (uid) => releaseHeldUntilAttach((held) => held !== uid));
}
