import { nextTick } from "vue";

/** The browser taking a pointer's capture away with no `pointerup` or `pointercancel`, sent from the element that held it.
 *  Built by hand because `trigger` makes this event non-bubbling, and the real one bubbles. */
export async function loseCapture(element: Element, pointerId: number): Promise<void> {
  element.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId, bubbles: true }));
  await nextTick();
}
