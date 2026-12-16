import { nextTick, watch } from "vue";
import { cellSlotKey } from "../components/cellSlotKey";
import { sortReorderEntrants, type ScreenSnapshot } from "../components/sortReorderEntrants";
import { attachFocusHeld, holdFocusOnNextAttach, takeAttachFocusHold } from "./useTerminalConnections";

// Moving a focused tile in the DOM blurs it, so the element is taken before the patch and given its
// focus back after. One that left the screen gets nothing: its keys must not land anywhere else.
const giveFocusBack = (typing: Element | null): void => {
  if (typing instanceof HTMLElement && typing !== document.body && typing.isConnected && document.activeElement !== typing)
    typing.focus({ preventScroll: true });
};

/** Keep the keyboard where the user is typing when a sort, not the user, changes the tiled screen
 *  (#4072): a cell it brings in mounts without taking focus. */
export function useSortReorderFocus(snapshot: () => ScreenSnapshot): void {
  watch(
    snapshot,
    (after, before) => {
      const entrants = sortReorderEntrants(before, after);
      if (entrants === null) return;
      const typing = document.activeElement;
      // Only holds set here are cleared after: one already there (#4046) belongs to its own attach.
      const held = entrants.map(cellSlotKey).filter((key) => !attachFocusHeld(key));
      held.forEach(holdFocusOnNextAttach);
      void nextTick(() => {
        held.forEach(takeAttachFocusHold);
        giveFocusBack(typing);
      });
    },
    { flush: "pre" },
  );
}
