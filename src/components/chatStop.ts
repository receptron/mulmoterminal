import type { TerminalAgent } from "../../common/sessionAgent";
import type { AttentionStatus } from "./attentionStatus";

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

/** Which agents the chat view is offered for: the ones that tell the host, in EVERY session, when
 *  they are stuck on a dialog. Today that is Claude.
 *
 *  The chat covers the terminal, so a dialog there is invisible, and what keeps a message from
 *  being typed into it is the session reading `blocked`. Claude reports that through its hooks.
 *  The others do not, or not always: Codex has a PermissionRequest hook, but it is switched off on
 *  Windows and for a session started with an initial prompt (`wantsCodexPermissionHook`), and its
 *  rollout reports turn boundaries only; Cursor's approval prompt has no usable event; Copilot's
 *  permissionRequest fires on every tool call whether or not anyone is asked; Antigravity registers
 *  nothing for input; Grok and Muse report nothing at all (docs/agent-capability-matrix.md). For
 *  those a chat message could land in an approval dialog nobody can see, with the chat showing it
 *  as sent — so they keep the terminal.
 *
 *  Per agent rather than per session on purpose: "this Codex session has its hook" is something
 *  only the host knows, and a table the client can read wrongly is worse than a narrower one.
 *
 *  A `Record` over every agent, so an eighth one has to be answered here rather than defaulting
 *  into a chat it cannot make safe. Reporting turn status is not enough to be listed. */
const REPORTS_DIALOGS: Record<TerminalAgent, boolean> = {
  claude: true,
  codex: false,
  antigravity: false,
  copilot: false,
  cursor: false,
  grok: false,
  muse: false,
};
export const chatOfferedFor = (agent: TerminalAgent): boolean => REPORTS_DIALOGS[agent];

/** Whose turn it is, as the CHAT needs it.
 *
 *  The cell's status puts "unread" ahead of "working": a session whose last reply nobody has looked
 *  at reads `done` even while its next turn runs, because the mark is what the grid is for. A tiled
 *  chat is exactly that case — it is not the viewed cell, so its replies stay unread — and sending
 *  a second message there left the status at `done` from the prompt to the final Stop: no reads, no
 *  Stop button, and no change of status to fetch the reply on. The chat asks a different question,
 *  "is a turn running", so a running turn wins over an unread mark. `blocked` is left alone: a
 *  dialog is what the turn is stuck on. */
export const chatStatusOf = (status: AttentionStatus, working: boolean): AttentionStatus => (working && status === "done" ? "working" : status);
