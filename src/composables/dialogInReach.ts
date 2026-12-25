// Whether a modal dialog is where the user can answer it. One can stay open where they cannot: in a cell parked out of sight,
// in the grid behind another screen, or in a screen that was closed.
import { onScopeDispose, ref, watch, type Ref } from "vue";

const MODAL = "[aria-modal=true]";
// What shows, hides, parks or covers a part of the page.
const WATCHED: MutationObserverInit = { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-modal", "class", "inert", "style"] };

const inReach = (dialog: Element): boolean => {
  // All zero when it is not laid out.
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  const onScreen = right > 0 && bottom > 0 && left < window.innerWidth && top < window.innerHeight;
  return onScreen && dialog.closest("[inert]") === null;
};

const modalsInReach = (): Element[] => [...document.querySelectorAll(MODAL)].filter(inReach);

// Opt-out, so that a dialog added later takes the keyboard without anyone listing it.
const COVERS_ONE_CELL = "[data-covers=cell]";

/** Whether a dialog covers the page now, so that the keyboard is its own. One that covers a single cell leaves the others in use. */
export const pageDialogInReach = (): boolean => modalsInReach().some((dialog) => !dialog.matches(COVERS_ONE_CELL));

/** Followed only while `wanted`: every change to the page, and every scroll in it, is looked at. */
export function useDialogInReach(wanted: Readonly<Ref<boolean>>): Readonly<Ref<boolean>> {
  const found = ref(false);
  const look = (): void => {
    found.value = modalsInReach().length > 0;
  };
  const observer = new MutationObserver(look);
  let moves = new AbortController();
  const stop = (): void => {
    observer.disconnect();
    moves.abort();
  };
  const follow = (on: boolean): void => {
    stop();
    if (!on) return;
    look();
    observer.observe(document.body, WATCHED);
    moves = new AbortController();
    const { signal } = moves;
    // A scroll inside the page does not bubble.
    window.addEventListener("scroll", look, { capture: true, passive: true, signal });
    window.addEventListener("resize", look, { signal });
  };
  watch(wanted, follow, { immediate: true });
  onScopeDispose(stop);
  return found;
}
