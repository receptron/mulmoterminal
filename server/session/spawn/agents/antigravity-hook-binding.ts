// Map a live antigravity session to the conversation its own hook names (antigravity-attribution.ts).
import { antigravityTurnPromptOf } from "../../../agents/antigravity/antigravity-hook.js";
import { hookBindingFor, hookConversationIdOf, turnIsOwn } from "../../../agents/antigravity/antigravity-attribution.js";
import { registeredTurnOwnership } from "../../activity/completion-hooks.js";
import {
  antigravityConfirmedConversations,
  antigravityConversations,
  antigravityUncheckedSurvivors,
  claimedAntigravityConversations,
  isUserScheduledSession,
  ptys,
  rememberAntigravityConversation,
} from "../../registry.js";
import { lostTerminalOf } from "../../pty/lost-terminals.js";
import { tmuxHoldsAgentNow } from "../../../infra/process/tmux-agent-held.js";

/** Give back a claim `sessionId`'s timing watcher took, unless something else holds the conversation:
 *  a live session's hook confirmed it, or another session's recorded mapping names it (a reaped
 *  session keeps its record, and boot claims it from there). The claim only keeps two watchers from
 *  picking one directory. */
export function releaseUnconfirmedAntigravityClaim(conversationId: string, sessionId: string): void {
  const confirmed = [...antigravityConfirmedConversations.values()].includes(conversationId);
  const mappedElsewhere = [...antigravityConversations].some(([owner, record]) => owner !== sessionId && record.conversationId === conversationId);
  if (confirmed || mappedElsewhere) return;
  claimedAntigravityConversations.delete(conversationId);
}

/** True when the session's persisted mapping changed, which is when its cell should re-read its badges. */
export function bindAntigravityConversationFromHook(sessionId: string, payload: unknown): boolean {
  // An agent that lost its terminal goes on, and its hook names its own conversation as before (#4329).
  const entry = ptys.get(sessionId) ?? lostTerminalOf(sessionId);
  const conversationId = hookConversationIdOf(payload);
  // Only a session we started as agy: a shell cell running agy by hand carries our session id in
  // its environment too, and its conversation is not one this session can resume.
  if (!entry || entry.agent !== "antigravity" || !conversationId) return false;
  const scheduledOrUnchecked = isUserScheduledSession(sessionId) || antigravityUncheckedSurvivors.has(sessionId);
  const ownsTurn = turnIsOwn(registeredTurnOwnership(sessionId, antigravityTurnPromptOf(payload)), scheduledOrUnchecked);
  if (hookBindingFor(antigravityConfirmedConversations.get(sessionId), ownsTurn) === "ignore") return false;
  // A hook can arrive after a close that found no terminal here to end.
  if (!ptys.has(sessionId) && !tmuxHoldsAgentNow(sessionId)) return false;
  antigravityConfirmedConversations.set(sessionId, conversationId);
  claimedAntigravityConversations.add(conversationId);
  const known = antigravityConversations.get(sessionId)?.conversationId;
  // Not re-recorded for a cwd alone: a reattach can carry the default workspace rather than the one
  // the surviving agy runs in, and rewriting it would move the conversation out of its own listing.
  if (known === conversationId) return false;
  // What the timing watcher wrote before the hook arrived was a guess, and it may be another's.
  if (known !== undefined) releaseUnconfirmedAntigravityClaim(known, sessionId);
  rememberAntigravityConversation(sessionId, conversationId, entry.cwd);
  return true;
}
