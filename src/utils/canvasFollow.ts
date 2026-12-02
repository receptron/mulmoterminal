// Where the Canvas auto-follow lands, and whether the reader is still following.
//
// The follow used to end the pane at the bottom of the newest card. For a card taller than the
// pane that shows only its end — a form opened on its submit button. It now lands on the newest
// card's TOP, clamped to the end of the pane, so a card shorter than the pane still ends the pane
// exactly as before.

export interface CanvasScrollBox {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

// "landed": at the landing position — a new card is followed and a resize re-pins.
// "reading": further down inside a newest card taller than the pane — a new card is still
//   followed, but a resize leaves the reader where they are.
// "away": above the landing position, looking at an earlier card — nothing moves them.
export type CanvasFollowState = "landed" | "reading" | "away";

/**
 * The scrollTop that shows the newest card from its top, given the card's top in the pane's
 * scroll coordinates. The pane's top padding is subtracted so the card sits where the first card
 * does. With no usable card position the landing is the end of the pane, which is what the
 * follow did before.
 */
export function newestCardLandingPx(box: CanvasScrollBox, cardTopPx: number | null, paddingTopPx: number): number {
  const overflowPx = box.scrollHeight - box.clientHeight;
  const endPx = Number.isFinite(overflowPx) ? Math.max(0, overflowPx) : 0;
  if (cardTopPx === null || !Number.isFinite(cardTopPx)) return endPx;
  const paddingPx = Number.isFinite(paddingTopPx) ? paddingTopPx : 0;
  return Math.min(endPx, Math.max(0, cardTopPx - paddingPx));
}

/**
 * Classify a scroll position against the landing position. A position that cannot be compared
 * counts as "landed": following is the default, and the pane re-classifies on its next scroll.
 */
export function canvasFollowState(scrollTop: number, landingPx: number, thresholdPx: number): CanvasFollowState {
  if (!Number.isFinite(scrollTop) || !Number.isFinite(landingPx) || !Number.isFinite(thresholdPx)) return "landed";
  if (scrollTop < landingPx - thresholdPx) return "away";
  if (scrollTop <= landingPx + thresholdPx) return "landed";
  return "reading";
}
