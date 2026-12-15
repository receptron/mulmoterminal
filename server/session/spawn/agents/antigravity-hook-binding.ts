// Map a live antigravity session to the conversation its own hook names (antigravity-attribution.ts).
import { antigravityTurnPromptOf } from "../../../agents/antigravity/antigravity-hook.js";
import { hookBindingFor, hookConversationIdOf } from "../../../agents/antigravity/antigravity-attribution.js";
import { sessionOwnsTurn } from "../../activity/completion-hooks.js";
import {
  antigravityConfirmedConversations,
  antigravityConversations,
  claimedAntigravityConversations,
  ptys,
  rememberAntigravityConversation,
} from "../../registry.js";

/** True when the session's persisted mapping changed, which is when its cell should re-read its badges. */
export function bindAntigravityConversationFromHook(sessionId: string, payload: unknown): boolean {
  const entry = ptys.get(sessionId);
  const conversationId = hookConversationIdOf(payload);
  // Only a session we started as agy: a shell cell running agy by hand carries our session id in
  // its environment too, and its conversation is not one this session can resume.
  if (!entry || entry.agent !== "antigravity" || !conversationId) return false;
  const ownsTurn = sessionOwnsTurn(sessionId, antigravityTurnPromptOf(payload));
  if (hookBindingFor(antigravityConfirmedConversations.get(sessionId), ownsTurn) === "ignore") return false;
  antigravityConfirmedConversations.set(sessionId, conversationId);
  claimedAntigravityConversations.add(conversationId);
  // Not re-recorded for a cwd alone: a reattach can carry the default workspace rather than the one
  // the surviving agy runs in, and rewriting it would move the conversation out of its own listing.
  if (antigravityConversations.get(sessionId)?.conversationId === conversationId) return false;
  rememberAntigravityConversation(sessionId, conversationId, entry.cwd);
  return true;
}
