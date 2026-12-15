// When the server tells every grid that a session's cell goes (#4073). Pure, so both rules are
// tested without a pty, a registry or tmux.
import type { SessionAgent } from "../../common/sessionAgent.js";

/** At a pty's own exit. Not a requested close: that exit runs even when killing tmux failed, so the
 *  close route speaks for it. Not a shell: a finished launcher keeps its result and its Relaunch. Not
 *  a direct pty killed by a signal: node-pty reports its code as 0, so it would read as a clean end. */
export const announcesCellClose = (agent: SessionAgent, closeAsked: boolean, directSignalDeath: boolean): boolean =>
  !closeAsked && agent !== "shell" && !directSignalDeath;

/** Only tmux answering, without the id, confirms it: a direct pty's own end cannot rule out a tmux
 *  survivor under the same id, and a probe that failed (`held` null) says nothing. So a host where tmux
 *  cannot be asked announces nothing, and its grids keep their cells as before. A requested direct pty
 *  that ignores SIGHUP may outlive this by the kill's escalation window; its entry is already gone. */
export const sessionConfirmedGone = (held: readonly string[] | null, sessionId: string): boolean => held !== null && !held.includes(sessionId);
