import { onBeforeUnmount, onMounted, type Ref } from "vue";
import { isImeConfirming } from "./imeComposition";

// What is in front of the overlay answers Escape by itself. The field for a feed's address is in a dialog without the role.
const ANSWERS_ESCAPE = "[role='dialog'], [data-testid='feeds-add-url']";
/** Asked by the event's path, which also goes through a plugin's shadow root and names a dialog already taken away. */
const isForSomethingInFront = (event: KeyboardEvent): boolean =>
  isImeConfirming(event) || event.composedPath().some((on) => on instanceof Element && on.matches(ANSWERS_ESCAPE));

// Close a full-screen overlay on Escape. The listener sits on window (not the overlay
// element) so it fires without the overlay holding focus.
export function useEscapeToClose(isOpen: Ref<boolean>, close: () => void): void {
  const onKeydown = (e: KeyboardEvent): void => {
    if (e.key === "Escape" && isOpen.value && !isForSomethingInFront(e)) close();
  };
  onMounted(() => window.addEventListener("keydown", onKeydown));
  onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
}
