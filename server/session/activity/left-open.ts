// What a session was in the middle of when the last host process ended (#4225): the agent goes on in tmux,
// and neither its open turn nor its dialog is reported again. Kept apart from `activity`, whose `waiting`
// flag is also the unread mark and goes once the terminal is viewed. Each is dropped by what ends it.
import type { Activity } from "../types.js";
import { blockedOnDialog } from "./activity-transition.js";
import { speaksForConversation } from "./conversation-hook.js";

const turns = new Set<string>();
const dialogs = new Set<string>();

const ENDS_TURN: ReadonlySet<string> = new Set(["Stop", "StopFailure", "UserPromptSubmit", "SessionStart"]);

/** Called once per session, with the activity the last process left on disk. */
export function noteLeftOpen(sessionId: string, restored: Activity): void {
  if (restored.working) turns.add(sessionId);
  if (blockedOnDialog(restored)) dialogs.add(sessionId);
}

/** The session's agent was started again, or its session is gone: what was open went with it. */
export function forgetLeftOpen(sessionId: string): void {
  turns.delete(sessionId);
  dialogs.delete(sessionId);
}

/** A subagent runs on while the main agent waits, so its hooks end nothing. `source` is a SessionStart's:
 *  a process other than the cell's own agent posts one too (conversation-hook.ts). */
export function leftOpenAfterHook(sessionId: string, hook: { event: string; agentId?: string | undefined; source?: unknown }): void {
  if (hook.agentId || hook.event === "Notification" || !speaksForConversation(hook.event, hook.source)) return;
  dialogs.delete(sessionId);
  if (ENDS_TURN.has(hook.event)) turns.delete(sessionId);
}

export const leftOpenOf = (sessionId: string): { turn: boolean; dialog: boolean } => ({ turn: turns.has(sessionId), dialog: dialogs.has(sessionId) });
