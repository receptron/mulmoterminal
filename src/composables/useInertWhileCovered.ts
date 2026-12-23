// Nothing in the grid holds the keyboard while another screen is in front of it (#4240): keys meant for that screen would
// reach a session nobody can see. `inert` refuses every way in at once, and leaves the terminals connected and sized.
// A cell shown in the pane beside a collection has left the grid's element, so it is not refused.
import { nextTick, watch, type Ref } from "vue";
import { gridCovered, isGoingToGrid, screenInFront } from "./gridCover";
import { suppressAttachFocusUntilSettled, tileUidOf } from "./sortEntrantFocus";

interface GridCells {
  enlargedUid: () => number | null;
  /** The cell shown in the pane beside a collection. It mounts again when it comes back. */
  lentUid: () => number | null;
  allUids: () => number[];
  focus: (uid: number) => void;
}

const isShown = (element: Element): boolean => element.getClientRects().length > 0;

// The button that closed the screen can still be the active element, hidden with it.
const keyboardInUse = (grid: HTMLElement): boolean => {
  const active = document.activeElement;
  if (active === null || active === document.body) return false;
  return grid.contains(active) || isShown(active);
};

// The document names only the host of a plugin's shadow root, and focusing that does nothing.
const innermost = (element: Element): Element => {
  const inner = element.shadowRoot?.activeElement;
  return inner ? innermost(inner) : element;
};

const focusedIn = (grid: HTMLElement): HTMLElement | null => {
  const active = document.activeElement;
  if (active === null || !grid.contains(active)) return null;
  const focused = innermost(active);
  return focused instanceof HTMLElement ? focused : null;
};

export function useInertWhileCovered(stage: Ref<HTMLElement | null>, cells: GridCells): void {
  let held: HTMLElement | null = null;
  let enlargedBefore: number | null = null;
  let chosen: number | null = null;
  let mayNotTakeIt: number[] = [];

  // By the address: a way back that is refused must not replace what the screen found here.
  const remember = (grid: HTMLElement, loading: boolean): void => {
    held = focusedIn(grid);
    chosen = null;
    // Loaded under the screen, the enlarged terminal never had its turn: it gets it when the grid shows.
    enlargedBefore = loading ? null : cells.enlargedUid();
  };
  // A cell gone to has the keyboard by now, and leaving the office can still take the element that holds it away.
  const chosenUid = (): number | null => {
    const active = document.activeElement;
    const uid = active === null || !isGoingToGrid() ? null : tileUidOf(active);
    const enlarged = cells.enlargedUid();
    return enlarged === null || enlarged === uid ? uid : null;
  };
  // Cells mount or change size in the patch that shows the grid, and each would take the keyboard by itself, the ones out
  // of sight too. Nobody picked one when the screen was just closed, so then none may.
  const comeBack = (): void => {
    chosen = chosenUid();
    const lent = cells.lentUid();
    if (!isGoingToGrid()) mayNotTakeIt = cells.allUids();
    else mayNotTakeIt = lent === null || lent === chosen ? [] : [lent];
  };
  const giveKeyboardBack = (grid: HTMLElement): void => {
    if (keyboardInUse(grid)) return;
    const uid = cells.enlargedUid();
    const target = chosen ?? (uid === enlargedBefore ? null : uid);
    if (target !== null) cells.focus(target);
    else if (held?.isConnected) held.focus({ preventScroll: true });
  };

  // Sync, both: a terminal attaching in the patch that shows the grid again must find it open.
  watch(
    [stage, screenInFront],
    ([grid, inFront], [before]) => {
      if (!grid) return;
      if (inFront) remember(grid, !before);
      else comeBack();
    },
    { immediate: true, flush: "sync" },
  );
  watch(
    [stage, gridCovered],
    ([grid, covered]) => {
      if (!grid) return;
      // A browser takes the focus off an inert element only at its next frame.
      if (covered) focusedIn(grid)?.blur();
      grid.toggleAttribute("inert", covered);
    },
    { immediate: true, flush: "sync" },
  );
  // Not in the sync one: the hold lasts until the running patch settles, and that has not started there.
  watch(screenInFront, (inFront) => !inFront && suppressAttachFocusUntilSettled(mayNotTakeIt), { flush: "pre" });
  // After the whole patch: only its last step hides the screen that was in front (`v-show`).
  watch(
    screenInFront,
    async () => {
      await nextTick();
      if (!screenInFront.value && stage.value) giveKeyboardBack(stage.value);
    },
    { flush: "post" },
  );
}
