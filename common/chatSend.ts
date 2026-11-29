// The chat view's send, on the wire (#3610). Both ends decide from these: the cell that posts a
// message, and the host that types it.
//
// The message is typed by the HOST, not by the browser. The chat covers the terminal, so what must
// never happen is a message being typed into a dialog nobody can see — its Enter picks whatever
// option is highlighted. Only the host can check for a dialog at the moment of the write; a check
// made in the browser is a moment old by the time the bytes go out, and several review rounds
// found one more gap in that moment each time.

/** POST. Body `{ text }`; the text may hold line breaks and arrives as one message. */
export const chatSendPath = (sessionId: string): string => `/api/terminal/${encodeURIComponent(sessionId)}/chat`;

/** Longer than a reply typed at a prompt (the board's limit), since a chat message may be a pasted
 *  page; bounded because it is typed into a terminal whole. */
export const CHAT_MAX_CHARS = 20_000;

/** The 409 `reason` when the session is waiting on a dialog: a question, or a permission prompt.
 *  Nothing was typed. */
export const CHAT_DIALOG_OPEN = "dialog-open";

/** How one send ended, as the chat shows it. `dialog`: refused, a dialog is open. `failed`: it did
 *  not reach the session, or the host could not be asked. */
export type ChatSendOutcome = "sent" | "dialog" | "failed";
