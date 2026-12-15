// Map a live antigravity session to the conversation its own hook names (antigravity-attribution.ts).
import { antigravityTurnPromptOf } from "../../../agents/antigravity/antigravity-hook.js";
import { hookBindingFor, hookConversationIdOf, turnIsOwn } from "../../../agents/antigravity/antigravity-attribution.js";
import { registeredTurnOwnership } from "../../activity/completion-hooks.js";
import {
  antigravityConfirmedConversations,
  antigravityConversations,
  claimedAntigravityConversations,
  isUserScheduledSession,
  ptys,
  rememberAntigravityConversation,
} from "../../registry.js";

/** Give back a claim the timing watcher took, unless a live session's own hook has confirmed it: the
 *  claim only keeps two watchers from picking one directory, and a confirmed one is spoken for. */
export function releaseUnconfirmedAntigravityClaim(conversationId: string): void {
  if ([...antigravityConfirmedConversations.values()].includes(conversationId)) return;
  claimedAntigravityConversations.delete(conversationId);
}

/** True when the session's persisted mapping changed, which is when its cell should re-read its badges. */
export function bindAntigravityConversationFromHook(sessionId: string, payload: unknown): boolean {
  const entry = ptys.get(sessionId);
  const conversationId = hookConversationIdOf(payload);
  // Only a session we started as agy: a shell cell running agy by hand carries our session id in
  // its environment too, and its conversation is not one this session can resume.
  if (!entry || entry.agent !== "antigravity" || !conversationId) return false;
  const ownsTurn = turnIsOwn(registeredTurnOwnership(sessionId, antigravityTurnPromptOf(payload)), isUserScheduledSession(sessionId));
  if (hookBindingFor(antigravityConfirmedConversations.get(sessionId), ownsTurn) === "ignore") return false;
  antigravityConfirmedConversations.set(sessionId, conversationId);
  claimedAntigravityConversations.add(conversationId);
  const known = antigravityConversations.get(sessionId)?.conversationId;
  // Not re-recorded for a cwd alone: a reattach can carry the default workspace rather than the one
  // the surviving agy runs in, and rewriting it would move the conversation out of its own listing.
  if (known === conversationId) return false;
  // What the timing watcher wrote before the hook arrived was a guess, and it may be another's.
  if (known !== undefined) releaseUnconfirmedAntigravityClaim(known);
  rememberAntigravityConversation(sessionId, conversationId, entry.cwd);
  return true;
}
