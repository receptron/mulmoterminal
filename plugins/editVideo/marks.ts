// The in and out marks, in the edit's time, as a range to cut. Pure.

/** A marked range shorter than this is a double press, not something to cut. */
const MIN_MARKED_S = 0.01;

export interface MarkedRange {
  from: number;
  to: number;
}

/** Both marks set, in either order, as a range; null while one is missing or they meet. */
export function markedRange(markIn: number | null, markOut: number | null): MarkedRange | null {
  if (markIn === null || markOut === null || !Number.isFinite(markIn) || !Number.isFinite(markOut)) return null;
  const range = { from: Math.min(markIn, markOut), to: Math.max(markIn, markOut) };
  return range.to - range.from >= MIN_MARKED_S ? range : null;
}
