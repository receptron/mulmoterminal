// What is written in each session's chat message box and not sent yet.
//
// Kept outside the cell, by session: a cell is mounted again when the collection pane takes it or
// gives it back (cellTeleport.ts), and what was being written must not go with the old mount. It
// is also how a request arrives in the box before its cell exists: a chat the office starts from a
// collection has its request put here for the user to read and send (useChatLauncher.ts), where a
// terminal would have had it typed into its input box.
//
// In memory only. A reload starts with empty boxes, as it did when the cell kept the text.
const drafts = new Map<string, string>();

export const heldChatDraft = (sessionId: string | null): string => (sessionId === null ? "" : (drafts.get(sessionId) ?? ""));

/** Keep `text` as what is being written to `sessionId`. An empty box keeps nothing. */
export function holdChatDraft(sessionId: string, text: string): void {
  if (text === "") drafts.delete(sessionId);
  else drafts.set(sessionId, text);
}

/** Test seam: forget every draft. Not used by the app. */
export function resetChatDrafts(): void {
  drafts.clear();
}
