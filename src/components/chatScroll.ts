// Whether the chat's reader is at the newest message, read off the scroller's geometry.
//
// Out of ChatView.vue so the rule can be tested without a layout engine, which jsdom does not have.

/** How close to the bottom still counts as "reading the newest", and so keeps following it. */
export const STICK_WITHIN_PX = 120;

export interface ScrollBox {
  scrollHeight: number;
  scrollTop: number;
  clientHeight: number;
}

/** No scroller yet is at the bottom: there is nothing above it to have scrolled to. A box whose
 *  numbers are not finite says nothing about where the reader is, and is not taken as the bottom —
 *  moving a reader on a reading that cannot be trusted is the thing this exists to avoid. */
export function isNearBottom(box: ScrollBox | null, withinPx: number = STICK_WITHIN_PX): boolean {
  if (box === null) return true;
  const gap = box.scrollHeight - box.scrollTop - box.clientHeight;
  return Number.isFinite(gap) && gap < withinPx;
}
