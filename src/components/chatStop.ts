// The chat view's Stop, as the two numbers its two halves have to agree on.
//
// Stop presses Escape and, a moment later, Ctrl-C to empty the agent's input box (TerminalCell.vue).
// A message sent between those two would be typed into the box and then cleared by the Ctrl-C — or
// submitted first, and then interrupted by it. So the chat holds its sends until the Ctrl-C has gone
// out (ChatView.vue). One file, because a hold shorter than the delay is that bug again.

/** How long after Escape the Ctrl-C follows: long enough for the agent to have put an interrupted
 *  prompt back in its box, which is the thing being cleared. */
export const CLEAR_BOX_AFTER_MS = 400;

/** How long the chat holds its sends after Stop: past the Ctrl-C, with room for it to be read. */
export const STOP_SETTLE_MS = 700;
