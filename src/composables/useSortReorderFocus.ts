import { getCurrentScope, nextTick, watch, type EffectScope, type Ref } from "vue";
import type { Cell, GridState } from "../components/gridTabs";
import { sortAloneChangedScreen, type ScreenSnapshot } from "../components/sortAloneChangedScreen";
import { holdUntilFirstAttach, isHeldUntilAttach, releaseHeldUntilAttach, suppressAttachFocusUntilSettled } from "./sortEntrantFocus";
import { cellSlotKey } from "../components/cellSlotKey";
import { holdFocusOnNextAttach } from "./useTerminalConnections";
import { collectionTerminalClaim } from "./collectionTerminalClaim";
import { holdLateArrivals, hostListStateFor, useKeyboardChoice, type HostListState, type KeyboardChoice } from "./lateRemoteFocus";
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

type GridSnapshot = ScreenSnapshot & { hosts: HostListState | null };

const sameCells = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id) => b.includes(id));

// The cell a change of the screen that is not a sort's was for: a remote one just added (a local one takes the keyboard as
// it mounts), else the one a jump goes to, else the one enlarged or collapsed. Null for a page turned, also out of an
// enlarged cell. A page or an enlarged cell that changed along with the cells there are is not read as the user's, although
// it may be: a cell added by the server or closed by itself changes them too. Undefined then, and nothing is chosen.
const cellWanted = (before: GridSnapshot, after: GridSnapshot, shown: Cell[], goingTo: number | null): number | null | undefined => {
  const storedBefore = new Set(before.storedIds);
  const waited = after.hosts === "loading" || before.hosts === "loading";
  const added = shown.filter((c) => waited && c.remoteHost && !storedBefore.has(c.id)).map((c) => c.uid);
  const newest = Math.max(goingTo ?? -1, ...added);
  if (newest >= 0) return newest;
  if (!sameCells(before.storedIds, after.storedIds)) return undefined;
  if (after.zoomedUid !== null && after.zoomedUid !== before.zoomedUid) return after.zoomedUid;
  if (before.zoomedUid !== after.zoomedUid && shown.some((c) => c.uid === before.zoomedUid)) return before.zoomedUid;
  return before.page === after.page ? undefined : null;
};

const noteChoice = (choice: KeyboardChoice, before: GridSnapshot, after: GridSnapshot, shown: Cell[]): void => {
  const goingTo = choice.goingTo();
  const wanted = cellWanted(before, after, shown, goingTo);
  if (wanted !== undefined && (goingTo === null || wanted !== goingTo)) choice.choose(wanted);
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

/** What the grid's own moves say: a page turned to follow a linked cell through a sort, and where the user last went. */
type GridMoves = { pageTurnedByLink?: () => boolean; keyboardChoice?: KeyboardChoice };

/** Keep the keyboard where the user is typing when a sort, not the user, changes what the grid shows
 *  (#4072): a terminal in a cell that patch brings onto the screen does not take focus, a moved element
 *  gets its focus back, and the keyboard selection does not stay on a cell the sort took away. A remote
 *  terminal that arrives late does not take it from where the user has gone since (#4239).
 *  Answers what does the same for a change made under a screen in front of the grid, called right after it. */
export function useSortReorderFocus(
  state: Ref<GridState>,
  displayCells: Ref<Cell[]>,
  selectedUid: Ref<number | null>,
  zoomedUid: Readonly<Ref<number | null>>,
  listMode: Readonly<Ref<boolean>>,
  jumps: GridMoves = {},
): () => void {
  const { keyboardChoice = useKeyboardChoice() } = jumps;
  const onSortAlone = onSortAloneOf(displayCells, selectedUid, useWaitingHolds(state));
  const screen = { state, displayCells, zoomedUid, listMode };
  // A cell enlarged from the start is one the user went to, unless a link has just gone to another.
  if (zoomedUid.value !== null && keyboardChoice.goingTo() === null) keyboardChoice.choose(zoomedUid.value);
  watch(
    (): GridSnapshot => ({ ...snapshotOf(screen), hosts: hostListStateFor(displayCells.value) }),
    (after, before) => {
      if (sortAloneChangedScreen(before, after, jumps.pageTurnedByLink?.() ?? false)) onSortAlone(before);
      else noteChoice(keyboardChoice, before, after, displayCells.value);
      // In the same watcher, so a choice made in the patch the list answers in is known.
      if (before.hosts === "loading" && after.hosts !== "loading") holdLateArrivals(displayCells.value, keyboardChoice.current(), after.zoomedUid);
    },
    { flush: "pre" },
  );
  return keepKeyboardInFrontOf(state, displayCells, selectedUid);
}
