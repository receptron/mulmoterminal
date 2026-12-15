// When the server tells every grid that a session's cell goes (#4073). Pure, so both rules are
// tested without a pty, a registry or tmux.
import type { SessionAgent } from "../../common/sessionAgent.js";

/** At a pty's own exit. Not a requested close: that exit runs even when killing tmux failed, so the
 *  close route speaks for it. Not a shell: a finished launcher keeps its result and its Relaunch. */
export const announcesCellClose = (agent: SessionAgent, closeAsked: boolean): boolean => !closeAsked && agent !== "shell";

/** After the close route's kill: only a confirmed end, because a grid acting on it drops cells for good.
 *  tmux still holding the id vetoes it, even for a direct pty, since a survivor can share its id. When
 *  tmux could not answer (`held` null) only a direct pty counts: the reap ended it, and nothing says tmux
 *  holds the id. */
export function sessionConfirmedGone(wasDirectPty: boolean, held: readonly string[] | null, sessionId: string): boolean {
  if (held === null) return wasDirectPty;
  return !held.includes(sessionId);
}
