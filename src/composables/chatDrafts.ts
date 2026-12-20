import { reactive } from "vue";
import { typedOnly } from "../components/chatPage";

// What is written in each session's chat message box and not sent yet.
//
// Kept outside the cell, by session: a cell is mounted again when the collection pane takes it or
// gives it back (cellTeleport.ts), and what was being written must not go with the old mount. It
// is also how a request arrives in the box before its cell exists: a chat the office starts from a
// collection has its request put here for the user to read and send (useChatLauncher.ts), where a
// terminal would have had it typed into its input box.
//
// Reactive, because the text can change under a cell that is already up: the request can be put
// here after the session's cell appeared (the host announces a session before it answers the call
// that started it), and a send that finishes after its cell was mounted anew empties the box of
// the new mount.
//
// In memory only. A reload starts with empty boxes, as it did when the cell kept the text.
const drafts = reactive(new Map<string, string>());

export const heldChatDraft = (sessionId: string | null): string => (sessionId === null ? "" : (drafts.get(sessionId) ?? ""));

/** Keep `text` as what is being written to `sessionId`. An empty box keeps nothing. */
export function holdChatDraft(sessionId: string, text: string): void {
  if (text === "") drafts.delete(sessionId);
  else drafts.set(sessionId, text);
}

/** `text` has gone to `sessionId`: stop holding it, unless something else has been written since. */
export function dropSentChatDraft(sessionId: string, text: string): void {
  if (typedOnly(heldChatDraft(sessionId)).trim() === text) drafts.delete(sessionId);
}

// Which conversation of a session a message was sent in from a chat. Kept here, outside the cell,
// for the draft's reason: a cell mounted anew while its first turn has not reached the transcript
// would otherwise read as a conversation nothing was said in. By conversation, since a `/clear`
// keeps the session and starts one nothing was said in.
const conversations = reactive(new Map<string, number>());
const sentIn = reactive(new Map<string, number>());

/** The session's conversation now: counted up each time one ends. Read when a send starts. */
export const chatConversation = (sessionId: string): number => conversations.get(sessionId) ?? 0;

export function noteChatConversationEnded(sessionId: string): void {
  conversations.set(sessionId, chatConversation(sessionId) + 1);
}

/** A send started in `conversation` went through; one that ended meanwhile marks nothing now. */
export function noteChatSent(sessionId: string, conversation: number): void {
  sentIn.set(sessionId, conversation);
}

export const chatSentIn = (sessionId: string | null): boolean => sessionId !== null && sentIn.get(sessionId) === chatConversation(sessionId);

/** Test seam: forget every draft and every send. Not used by the app. */
export function resetChatDrafts(): void {
  drafts.clear();
  sentIn.clear();
  conversations.clear();
}
