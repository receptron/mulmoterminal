// Whether a resize frame's width reaches the pty now, or waits for the agent's turn to end (#2943).
//
// Every width change costs a Claude cell one more copy of its screen in the tmux history: Claude
// Code repaints the whole frame on SIGWINCH without clearing scrollback, and a narrower width
// reflows the old frame upwards first (anthropics/claude-code#46834). Mid-reply that copy is the
// longest one, and enlarging a cell and restoring it while the agent works costs two. So while the
// session is working a new width is held, and only the height goes; the turn's end applies what
// was asked for last. A request back to the width the pty already has drops the held one, so an
// enlarge and a restore inside one turn cost nothing. Pure.

export interface PtySize {
  cols: number;
  rows: number;
}

export interface ResizeDecision {
  /** What the pty is resized to now. */
  apply: PtySize;
  /** What to apply once the turn ends, or null when nothing waits. */
  held: PtySize | null;
}

/**
 * @param applied the size the pty has now, or null when it is not known — then there is nothing
 *   to compare against, and the request goes as it is.
 */
export function resizeDecision(working: boolean, applied: PtySize | null, requested: PtySize): ResizeDecision {
  if (!working || applied === null || applied.cols === requested.cols) return { apply: requested, held: null };
  return { apply: { cols: applied.cols, rows: requested.rows }, held: requested };
}
