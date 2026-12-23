// Nothing in the grid holds the keyboard while another screen is in front of it (#4240): keys meant for that screen would
// reach a session nobody can see. `inert` refuses every way in at once, and leaves the terminals connected and sized.
// A cell shown in the pane beside a collection has left the grid's element, so it is not refused.
import { nextTick, watch, type Ref } from "vue";
import { gridCovered } from "./gridCover";

interface Enlarged {
  uid: () => number | null;
  focus: (uid: number) => void;
}

const isShown = (element: Element): boolean => element.getClientRects().length > 0;

// The button that closed the screen can still be the active element, hidden with it.
const keyboardInUse = (grid: HTMLElement): boolean => {
  const active = document.activeElement;
  if (active === null || active === document.body) return false;
  return grid.contains(active) || isShown(active);
};

export function useInertWhileCovered(stage: Ref<HTMLElement | null>, enlarged: Enlarged): void {
  let held: HTMLElement | null = null;
  let enlargedBefore: number | null = null;

  const takeKeyboard = (grid: HTMLElement, loading: boolean): void => {
    const active = document.activeElement;
    held = active instanceof HTMLElement && grid.contains(active) ? active : null;
    // Loaded under the screen, the enlarged terminal never had its turn: it gets it when the grid shows.
    enlargedBefore = loading ? null : enlarged.uid();
    // A browser takes the focus off an inert element only at its next frame.
    held?.blur();
  };
  const giveKeyboardBack = (grid: HTMLElement): void => {
    if (keyboardInUse(grid)) return;
    const uid = enlarged.uid();
    if (uid !== null && uid !== enlargedBefore) enlarged.focus(uid);
    else if (held?.isConnected) held.focus({ preventScroll: true });
  };

  // Sync: a terminal attaching in the patch that shows the grid again must find it open.
  watch(
    [stage, gridCovered],
    ([grid, covered], [before]) => {
      if (!grid) return;
      if (covered) takeKeyboard(grid, !before);
      grid.toggleAttribute("inert", covered);
    },
    { immediate: true, flush: "sync" },
  );
  // After the whole patch: only its last step hides the screen that was in front (`v-show`).
  watch(
    gridCovered,
    async () => {
      await nextTick();
      if (!gridCovered.value && stage.value) giveKeyboardBack(stage.value);
    },
    { flush: "post" },
  );
}
