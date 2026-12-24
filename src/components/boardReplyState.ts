// What is written to a cell on the board and not sent yet, and the send of its reply, by session.
//
// Kept outside the cell's panel: that goes with the board whenever another screen comes in front, also while a send is under way. In
// memory only.
import { reactive } from "vue";

export interface BoardReplyState {
  text: string;
  sending: boolean;
  error: string | null;
  /** An answer in the user's own words, and the question it is to. */
  words: { toolUseId: string; text: string } | null;
}

const replies = new Map<string, BoardReplyState>();

export function boardReplyState(session: string): BoardReplyState {
  const known = replies.get(session);
  if (known) return known;
  const fresh = reactive<BoardReplyState>({ text: "", sending: false, error: null, words: null });
  replies.set(session, fresh);
  return fresh;
}

/** Test seam: forget every reply. Not used by the app. */
export function resetBoardReplies(): void {
  replies.clear();
}
