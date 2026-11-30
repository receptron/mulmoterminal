// Whether a session's agent is still at what it shows before its first hook: a login, the trust
// dialog, an update notice. None of those is reported, so the only thing the host can know is that
// it started the program and has heard nothing from it yet.
//
// Only a program THIS host started counts. A session that outlived a host restart is attached to,
// not started, and posts nothing until its next turn: holding it to "no hook heard" would refuse
// every chat message to it for good. So an attach changes nothing here, and a host that cannot
// tell answers "not at a startup screen".
import type { SessionAgent } from "../../common/sessionAgent.js";

// Kept here rather than in the registry: both are this file's to write, and nothing else does.

/** Sessions whose agent has posted a hook at all, so it is past its startup screens. This is what
 *  tells the chat view the terminal underneath holds no screen it must show
 *  (src/components/chatStarting.ts). */
const hookHeard = new Set<string>();

/** Sessions whose agent THIS host started and which has posted no hook since. Empty after a host
 *  restart. */
const awaitingFirstHook = new Set<string>();

/** Called by the one step every agent spawner ends on. Claude is the only agent whose hooks are
 *  installed for every session, so it is the only one that can be waited for. */
export function noteAgentStarted(sessionId: string, agent: SessionAgent, reattached: boolean): void {
  if (reattached) return;
  hookHeard.delete(sessionId);
  if (agent === "claude") awaitingFirstHook.add(sessionId);
  else awaitingFirstHook.delete(sessionId);
}

export function noteAgentHook(sessionId: string): void {
  hookHeard.add(sessionId);
  awaitingFirstHook.delete(sessionId);
}

/** The user typed into the session's terminal themselves: whatever startup screen it was on, they
 *  have seen it and are answering it. Without this, an agent whose hooks never arrive (hooks
 *  disabled, curl failing) would have its chat refused for good. Not a hook: nothing says the
 *  agent is past its startup screens, so `agentHeard` is left alone. */
export function noteUserTypedAtStartup(sessionId: string): void {
  awaitingFirstHook.delete(sessionId);
}

/** The host started this session's agent and it has not posted a hook since. */
export const atStartupScreen = (sessionId: string): boolean => awaitingFirstHook.has(sessionId);

/** The session's agent has posted a hook. */
export const agentHeard = (sessionId: string): boolean => hookHeard.has(sessionId);

/** The session is gone: forget both answers. */
export function forgetAgentStartup(sessionId: string): void {
  hookHeard.delete(sessionId);
  awaitingFirstHook.delete(sessionId);
}
