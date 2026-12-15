// Which agy conversation a session is running. agy's hooks name it (`conversationId`, the name of
// its directory under `brain/`) and our session rides in `x-mt-session`, so a hook is the authority.
// The timing watcher is only the fallback for a session whose hooks are not loaded: it takes the one
// new directory, which is another session's whenever that one sends its first prompt sooner — agy
// creates the directory at the first prompt, not at launch.
import { isRecord } from "../../../common/isRecord.js";
import { isAntigravityConversationId } from "./antigravity-session.js";

/** The conversation a hook payload speaks for, or null when it names none we could map. */
export function hookConversationIdOf(payload: unknown): string | null {
  const id = isRecord(payload) ? payload.conversationId : undefined;
  return typeof id === "string" && isAntigravityConversationId(id) ? id : null;
}

/** What to do with the watcher's answer once the hooks had their chance to speak:
 *  - `record` — no hook has said anything about this session or this conversation;
 *  - `drop` — a hook bound the conversation to another session, which keeps the claim;
 *  - `release` — a hook mapped THIS session elsewhere, so the directory may be a hook-less session's
 *    and the claim the watcher took is given back. */
export type WatchedConversationOutcome = "record" | "drop" | "release";

export function watchedConversationOutcome(sessionId: string, candidate: string, hookConversations: ReadonlyMap<string, string>): WatchedConversationOutcome {
  const boundElsewhere = [...hookConversations].some(([owner, id]) => id === candidate && owner !== sessionId);
  if (boundElsewhere) return "drop";
  const own = hookConversations.get(sessionId);
  if (own === undefined) return "record";
  return own === candidate ? "drop" : "release";
}
