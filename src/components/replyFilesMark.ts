// Whether the enlarged cell's header says its last reply named files (#4065), and which files the
// person has already seen in the Files pane, where the strip lists them. Seen once, the mark stays
// away for that set: it comes back only when a later reply names different files.

export interface ReplyFilesMarkState {
  /** The viewable files the cell's last reply names. */
  files: readonly string[];
  /** Whether the Files pane is on screen for this cell now. */
  paneOpenHere: boolean;
  /** The set this cell's files were last seen as, null before any. */
  seenKey: string | null;
}

/** One string per set of files, in reply order. */
export const replyFilesKey = (files: readonly string[]): string => files.join("\n");

/** How many files the mark announces; 0 hides it. */
export function replyFilesMarkCount(state: ReplyFilesMarkState): number {
  if (state.files.length === 0 || state.paneOpenHere) return 0;
  return replyFilesKey(state.files) === state.seenKey ? 0 : state.files.length;
}

/** The seen set after this moment: the files on show while the pane is open here count as seen. */
export function replyFilesSeen(state: ReplyFilesMarkState): string | null {
  return state.paneOpenHere && state.files.length > 0 ? replyFilesKey(state.files) : state.seenKey;
}
