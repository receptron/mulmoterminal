// Whether a session's agent is still at what it shows before its first hook: a login, the trust
// dialog, an update notice. None of those is reported, so all the host can know is that the program
// was started and nothing has been heard from it yet.
//
// That is recorded twice. In this process, for a program this process started. And on the tmux
// session, as a mark set when the session is created and unset at the first hook (STARTUP_MARK_ENV),
// because the session outlives a host restart and this process's memory does not. A session that is
// attached to is asked for its mark once its client is on it, and is held until it has answered.
//
// A hook lost while no host was listening leaves the mark on a session that is past its startup
// screen. Its chat then stays held until the next hook, or until the user types in its terminal.
import { tmuxClearStartupMark, tmuxStartupMarked } from "../infra/process/tmux.js";

// Kept here rather than in the registry: all of it is this file's to write, and nothing else does.

/** Sessions whose agent has posted a hook at all, so it is past its startup screens. This is what
 *  tells the chat view the terminal underneath holds no screen it must show
 *  (src/components/chatStarting.ts). */
const hookHeard = new Set<string>();

/** Sessions whose agent was started and has posted no hook since. */
const awaitingFirstHook = new Set<string>();

/** Sessions attached to and not yet asked for their mark. */
const unsettled = new Set<string>();

/** Sessions let go by an Enter the user typed, with nothing yet to show that it reached the agent (startup-over.ts). */
const entered = new Set<string>();

/** The unsetting of a session's mark, while it runs: a read of the mark waits for it. */
const clearing = new Map<string, Promise<void>>();

/** Sessions with no pty here whose mark has been unset already, so each is unset once. */
const clearedUnattached = new Set<string>();

function clearMark(sessionId: string): void {
  const done = tmuxClearStartupMark(sessionId)
    .catch(() => undefined)
    .finally(() => {
      if (clearing.get(sessionId) === done) clearing.delete(sessionId);
    });
  clearing.set(sessionId, done);
}

/** Called by the one step every agent spawner ends on. `awaitsHook`: it may show a screen before its first hook, so it is
 *  waited for, and its session carries the mark. That is every Claude, whose hooks are installed for every session, and an
 *  Antigravity in a directory it does not trust yet. Of one attached to: its session may carry the mark. */
export function noteAgentStarted(sessionId: string, reattached: boolean, awaitsHook: boolean): void {
  entered.delete(sessionId);
  clearedUnattached.delete(sessionId);
  if (reattached) {
    // Whatever this process remembers, the session answers: the one attached to can be a new one,
    // created because the one that was asked about ended before its client reached it.
    if (awaitsHook) unsettled.add(sessionId);
    return;
  }
  unsettled.delete(sessionId);
  hookHeard.delete(sessionId);
  if (awaitsHook) awaitingFirstHook.add(sessionId);
  else awaitingFirstHook.delete(sessionId);
}

/** Attached to in a directory whose question it may still be showing. Its mark is not asked: a session from before that mark
 *  was set for its agent has none, and one that got past the question would be in a trusted directory. */
export function noteStillAsking(sessionId: string): void {
  unsettled.delete(sessionId);
  hookHeard.delete(sessionId);
  awaitingFirstHook.add(sessionId);
}

/** The client is on the session, so the session it shows is the one to ask. A hook that arrived
 *  first has already answered. */
export async function settleAttached(sessionId: string): Promise<void> {
  if (!unsettled.has(sessionId)) return;
  await clearing.get(sessionId);
  const marked = await tmuxStartupMarked(sessionId).catch(() => null);
  if (!unsettled.delete(sessionId)) return;
  // Only tmux saying the mark is gone lets the session go. No answer keeps it held, as marked.
  if (marked === false) {
    awaitingFirstHook.delete(sessionId);
    // The mark is unset at the first hook, or at an Enter the user typed over a startup screen:
    // either way the session is past those screens, which is what `agentHeard` answers. A host
    // that restarted remembers no hook, and without this the chat kept its window onto the
    // terminal open over a session that had been waiting at its prompt for hours.
    hookHeard.add(sessionId);
    return;
  }
  hookHeard.delete(sessionId);
  awaitingFirstHook.add(sessionId);
}

export function noteAgentHook(sessionId: string): void {
  if (!hookHeard.has(sessionId) || unsettled.has(sessionId)) clearMark(sessionId);
  entered.delete(sessionId);
  hookHeard.add(sessionId);
  awaitingFirstHook.delete(sessionId);
  unsettled.delete(sessionId);
}

/** A hook from a session with no pty here: a host that restarted has not attached to it yet. Nothing
 *  is remembered about its agent, but its mark is unset, so the attach that follows finds it past its
 *  startup screen. */
export function noteUnattachedHook(sessionId: string): void {
  if (clearedUnattached.has(sessionId)) return;
  clearedUnattached.add(sessionId);
  clearMark(sessionId);
}

/** The user answered something in the session's terminal themselves: an Enter they typed. Whatever
 *  startup screen it was on, they have seen it and answered it. Without this, an agent whose hooks
 *  never arrive (hooks disabled, curl failing) would have its chat refused for good. Only an Enter:
 *  an arrow key moves within a dialog and leaves it open. Not a hook: nothing says the agent is
 *  past its startup screens, so `agentHeard` is left alone. The session's mark stays until the screen
 *  is seen to be gone: the Enter may have gone to a popup over it. */
export function noteUserTypedAtStartup(sessionId: string, data: string): void {
  if (!/[\r\n]/.test(data)) return;
  const held = awaitingFirstHook.delete(sessionId);
  if (unsettled.delete(sessionId) || held) entered.add(sessionId);
}

/** Only that Enter says the agent is past its startup screen. */
export const isEnteredAtStartup = (sessionId: string): boolean => entered.has(sessionId);

/** The screen is gone, so a host restart need not hold the session for a hook that may never come. */
export function noteStartupOver(sessionId: string): void {
  if (entered.delete(sessionId)) clearMark(sessionId);
}

/** The agent may be at a screen no hook reports: started with no hook since, or not asked yet. */
export const atStartupScreen = (sessionId: string): boolean => awaitingFirstHook.has(sessionId) || unsettled.has(sessionId);

/** The session's agent has posted a hook. */
export const agentHeard = (sessionId: string): boolean => hookHeard.has(sessionId);

/** The session is gone: forget every answer. Its mark goes with its tmux session. */
export function forgetAgentStartup(sessionId: string): void {
  hookHeard.delete(sessionId);
  awaitingFirstHook.delete(sessionId);
  unsettled.delete(sessionId);
  entered.delete(sessionId);
  clearedUnattached.delete(sessionId);
}
