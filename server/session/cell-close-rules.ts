// When the server tells every grid that a session's cell goes (#4073). Pure, so both rules are
// tested without a pty, a registry or tmux.
import type { SessionAgent } from "../../common/sessionAgent.js";

/** At a pty's own exit. Not a requested close: that exit runs even when killing tmux failed, so the
 *  close route speaks for it. Not a shell: a finished launcher keeps its result and its Relaunch. */
export const announcesCellClose = (agent: SessionAgent, closeAsked: boolean): boolean => !closeAsked && agent !== "shell";

/** After the close route's kill: only a confirmed end, because a grid acting on it drops cells for good.
 *  A direct pty ended with the reap. `held` is null when tmux could not be asked, which reads like an
 *  absent session otherwise; a cached "no tmux" is not asked at all, since a boot probe can time out. */
export function sessionConfirmedGone(wasDirectPty: boolean, held: readonly string[] | null, sessionId: string): boolean {
  if (wasDirectPty) return true;
  return held !== null && !held.includes(sessionId);
}
