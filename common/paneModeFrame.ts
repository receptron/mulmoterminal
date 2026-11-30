// The `paneMode` frame a terminal socket carries: whether the tmux pane is in copy-mode (#2207), and
// whether copy-mode has reached the top of the pane's history (#3649).
//
// In `common/` because the server writes it and the browser decides from it — the banner from the
// first field, the conversation button from both.

export interface PaneModeFrame {
  type: "paneMode";
  inCopyMode: boolean;
  atTop: boolean;
}

/** The frame's two answers, or null for any frame that is not a well-formed `paneMode`. Null rather
 *  than a default so a malformed frame leaves what is shown as it was instead of taking it down.
 *  `atTop` is read as false when absent: a server from before #3649 never reports a top. */
export function paneModeOf(msg: Record<string, unknown>): Omit<PaneModeFrame, "type"> | null {
  if (msg.type !== "paneMode" || typeof msg.inCopyMode !== "boolean") return null;
  return { inCopyMode: msg.inCopyMode, atTop: msg.inCopyMode && msg.atTop === true };
}
