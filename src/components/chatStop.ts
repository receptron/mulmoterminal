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

/** Whether the agent's input box may be emptied before a chat message is typed into it.
 *
 *  The box keeps whatever was typed in the terminal until it is submitted, so a message sent from
 *  the chat lands AFTER that draft and the two are submitted as one — while the chat shows only the
 *  new one as sent. Ctrl-C empties the box, and is a no-op on an empty one. It is also what
 *  interrupts a running turn, so it is sent only where this cell KNOWS the session is idle: a Claude
 *  whose last reported event is the end of a turn. The same rule, for the same reason, as the
 *  phone's sender (`canClearInputBox` in server/backends/remoteHost/terminalInput.ts) — restated
 *  here because that one reads the host's activity record and this one the cell's copy of it.
 *
 *  A session that has not finished a turn yet is not cleared: nothing has said it is idle. */
export const mayClearBoxBeforeSend = (agent: string, working: boolean, lastEvent: string | null): boolean =>
  agent === "claude" && !working && lastEvent === "Stop";

/** How long after one chat send the next is refused. A send is two writes — the text, then the
 *  submit up to 200 ms later (useTerminalConnections.ts) — and a second send arriving between them
 *  would empty the box of the first one's text before it was submitted. */
export const SEND_SETTLE_MS = 300;
