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
  /** Whether the cell last gone to has no terminal yet, and takes the keyboard when it does. */
  awaited: () => boolean;
  focus: (uid: number) => void;
}

// What someone types to a session in. A note or a search field that closed on losing the keyboard is not followed by it.
const SESSION_INPUTS = '.xterm-helper-textarea, [data-testid="chat-input"]';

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

/** What had the keyboard when a screen came in front of the grid, and who gets it when the grid shows again. */
function keyboardReturn(cells: GridCells) {
  let held: HTMLElement | null = null;
  let enlargedBefore: number | null = null;
  let chosen: number | null = null;
  let heldUid: number | null = null;
  let lent: number | null = null;
  let picked = false;

  // By the address: a way back that is refused must not replace what the screen found here.
  const remember = (grid: HTMLElement, loading: boolean): void => {
    held = focusedIn(grid);
    heldUid = held?.matches(SESSION_INPUTS) ? tileUidOf(held) : null;
    chosen = null;
    // Loaded under the screen, the enlarged terminal never had its turn: it gets it when the grid shows.
    enlargedBefore = loading ? null : cells.enlargedUid();
  };
  // Beside an enlarged cell the others are out of sight, or too small to type in.
  const inSight = (uid: number | null): number | null => {
    const enlarged = cells.enlargedUid();
    return enlarged === null || enlarged === uid ? uid : null;
  };
  // A cell gone to has the keyboard by now, and leaving the office can still take the element that holds it away.
  const chosenUid = (): number | null => {
    const active = document.activeElement;
    return active === null || !picked ? null : inSight(tileUidOf(active));
  };
  const comeBack = (): void => {
    picked = isGoingToGrid();
    chosen = chosenUid();
    lent = cells.lentUid();
  };
  // Cells mount or change size in the patch that shows the grid, and each would take the keyboard by itself, the ones out
  // of sight too. Nobody picked one when the screen was just closed, so then none may. One coming back from beside a
  // collection never may: its terminal mounts before the chat over it, which then would not get the keyboard.
  const heldBack = (): number[] => {
    if (!picked) return cells.allUids();
    return lent === null ? [] : [lent];
  };
  const giveKeyboardBack = (grid: HTMLElement): void => {
    if (keyboardInUse(grid)) return;
    const enlarged = cells.enlargedUid();
    const target = chosen ?? (enlarged === enlargedBefore ? null : enlarged);
    if (target !== null) return cells.focus(target);
    if (picked && cells.awaited()) return;
    if (held?.isConnected) return held.focus({ preventScroll: true });
    // Its cell can have mounted again since, with another message box.
    const again = inSight(heldUid);
    if (again !== null) cells.focus(again);
  };
  return { remember, comeBack, heldBack, giveKeyboardBack };
}

export function useInertWhileCovered(stage: Ref<HTMLElement | null>, cells: GridCells): void {
  const { remember, comeBack, heldBack, giveKeyboardBack } = keyboardReturn(cells);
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
  // Not in the sync one: the hold lasts until the running patch settles, and that has not started there. The office adds
  // its cell in between, too.
  watch(screenInFront, (inFront) => !inFront && suppressAttachFocusUntilSettled(heldBack()), { flush: "pre" });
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
