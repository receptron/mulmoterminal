// Map a live antigravity session to the conversation its own hook names. The hook is the authority
// (antigravity-attribution.ts), so it also replaces whatever the timing watcher recorded earlier.
import { hookConversationIdOf } from "../../../agents/antigravity/antigravity-attribution.js";
import {
  antigravityConversations,
  antigravityHookConversations,
  claimedAntigravityConversations,
  ptys,
  rememberAntigravityConversation,
} from "../../registry.js";

/** True when the session's mapping changed, which is when its cell should re-read its badges. */
export function bindAntigravityConversationFromHook(sessionId: string, payload: unknown): boolean {
  const entry = ptys.get(sessionId);
  const conversationId = hookConversationIdOf(payload);
  // Only a session we started as agy: a shell cell running agy by hand carries our session id in
  // its environment too, and its conversation is not one this session can resume.
  if (!entry || entry.agent !== "antigravity" || !conversationId) return false;
  claimedAntigravityConversations.add(conversationId);
  antigravityHookConversations.set(sessionId, conversationId);
  const known = antigravityConversations.get(sessionId);
  if (known?.conversationId === conversationId && known.cwd === entry.cwd) return false;
  rememberAntigravityConversation(sessionId, conversationId, entry.cwd);
  return true;
}
