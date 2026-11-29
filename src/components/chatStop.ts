import type { TerminalAgent } from "../../common/sessionAgent";
import type { AttentionStatus } from "./attentionStatus";

// Which agents get the chat view, and whose turn it is as the chat reads it. Stop itself is typed by
// the host, in the queue the chat's sends go through (common/chatSend.ts `chatInterruptPath`).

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
