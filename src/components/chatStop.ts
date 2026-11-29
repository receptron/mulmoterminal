import type { TerminalAgent } from "../../common/sessionAgent";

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

/** The clear above, allowed ONCE per finished turn.
 *
 *  "Idle" is the last thing the cell was told, and a send does not change what it was told: until
 *  the new turn's first report arrives, the cell still reads "the previous turn finished". A second
 *  send in that gap would clear again — and by then the first message's turn is running, so the
 *  Ctrl-C interrupts it. Time passing is not evidence either way, on a remote cell least of all.
 *  So a send consumes the idle state, and only the end of a turn that STARTED AFTER that send gives
 *  it back. The start matters: a message sent while a turn is running is queued behind it, and that
 *  turn ending says nothing about the queued one, which is about to start. */
export function createBoxClearGate(): {
  mayClear: (agent: string, working: boolean, lastEvent: string | null) => boolean;
  sent: () => void;
  turnStarted: () => void;
  turnEnded: () => void;
} {
  let consumed = false;
  let awaitingStart = false;
  return {
    mayClear: (agent, working, lastEvent) => !consumed && mayClearBoxBeforeSend(agent, working, lastEvent),
    sent: () => {
      consumed = true;
      awaitingStart = true;
    },
    turnStarted: () => {
      awaitingStart = false;
    },
    turnEnded: () => {
      if (!awaitingStart) consumed = false;
    },
  };
}

/** Whether an agent tells the host when its turns start and end.
 *
 *  The chat reads the transcript while a turn runs, and "a turn runs" is the working dot. Grok and
 *  Muse drive neither dot (docs/agent-capability-matrix.md), so for them the status reads idle from
 *  the first prompt to the last reply and a chat that waited for it would never read again. Those
 *  are followed for as long as the chat is on screen instead.
 *
 *  A `Record` over every agent, so an eighth one is a type error here rather than a chat that
 *  silently stops following it. */
const REPORTS_TURNS: Record<TerminalAgent, boolean> = {
  claude: true,
  codex: true,
  antigravity: true,
  copilot: true,
  cursor: true,
  grok: false,
  muse: false,
};
export const agentReportsTurns = (agent: TerminalAgent): boolean => REPORTS_TURNS[agent];
