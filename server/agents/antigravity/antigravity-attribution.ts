// Which agy conversation a session is running. agy's hooks name it (`conversationId`, the name of
// its directory under `brain/`) and our session rides in `x-mt-session`. The timing watcher cannot be
// trusted where hooks run: agy creates the directory at the first prompt, not at launch, so the one
// new directory an idle cell's watcher sees is whichever cell was typed into first.
import { isRecord } from "../../../common/isRecord.js";
import { isAntigravityConversationId } from "./antigravity-session.js";

/** The conversation a hook payload speaks for, or null when it names none we could map. */
export function hookConversationIdOf(payload: unknown): string | null {
  const id = isRecord(payload) ? payload.conversationId : undefined;
  return typeof id === "string" && isAntigravityConversationId(id) ? id : null;
}

/** What a hook naming `candidate` does to a session whose conversation is `confirmed`:
 *  - `bind` — nothing is confirmed yet and the turn is the session's own;
 *  - `ignore` — anything else. Once confirmed the session keeps its conversation: an agy started
 *    from inside it inherits its session id, and that child's hooks name the child's conversation.
 *    `ownsTurn` is false for a turn a scheduled run's seed did not start, for the same reason. */
export type HookBinding = "bind" | "ignore";

export function hookBindingFor(confirmed: string | undefined, ownsTurn: boolean): HookBinding {
  return confirmed === undefined && ownsTurn ? "bind" : "ignore";
}

/** Whether a hook's turn is the session's own. `registered` is what the session's completion hook says
 *  (undefined when none is registered). A scheduled run's says so only while it is registered, and it
 *  is consumed when the run ends or lost on a restart: after that nothing can tell its turns from a
 *  child's, so they are not its own. */
export const turnIsOwn = (registered: boolean | undefined, scheduled: boolean): boolean => registered ?? !scheduled;

/** Whether a fresh session's conversation is left to its hooks rather than to the timing watcher. */
export function leavesAttributionToHooks(hooksReady: boolean, resuming: boolean, known: boolean): "hooks" | "watcher" | "none" {
  if (resuming || known) return "none";
  return hooksReady ? "hooks" : "watcher";
}
