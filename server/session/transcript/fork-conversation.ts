// Pure decision for whether a forked transcript holds the conversation yet.
//
// ← forks claude into a background process under a new id, and that file starts as metadata only
// (`ai-title`, `agent-name`). The pre-fork history is copied into it at the fork's first turn, so
// until then the conversation is still the one the cell was reading before the fork (#3860).
import { isRecord } from "../../../common/isRecord.js";

/** How much of a transcript's head the check reads. An empty fork is a few hundred bytes. */
export const FORK_HEAD_WINDOW_BYTES = 64 * 1024;

const CONVERSATION_TYPES = new Set(["user", "assistant"]);

function isConversationLine(line: string): boolean {
  try {
    const record: unknown = JSON.parse(line);
    return isRecord(record) && typeof record.type === "string" && CONVERSATION_TYPES.has(record.type);
  } catch {
    return false;
  }
}

/** Whether a transcript's head shows a conversation. `filledWindow`: the file is at least as long as
 *  the window, which metadata alone never is — and a cut-off last line could not be judged anyway. */
export function headHasConversation(head: string, filledWindow: boolean): boolean {
  if (filledWindow) return true;
  return head.split("\n").some(isConversationLine);
}
