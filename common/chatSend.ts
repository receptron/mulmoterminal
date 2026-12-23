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

/** POST, no body. The chat's Stop: the host types Escape, then Ctrl-C after CLEAR_BOX_AFTER_MS, in the
 *  same per-session queue as the chat's sends. Over the browser's terminal socket instead, the two
 *  transports raced: a send could reach the PTY before Stop's Ctrl-C and be emptied by it, or clear
 *  just before it and make it the second press that exits Claude Code. 200 once the Escape is
 *  written; 409 when the session has no live terminal here. */
export const chatInterruptPath = (sessionId: string): string => `/api/terminal/${encodeURIComponent(sessionId)}/chat-interrupt`;

/** How long after Stop's Escape its Ctrl-C follows: long enough for Claude Code to have put an
 *  interrupted prompt back in its box, which is what the Ctrl-C empties. */
export const CLEAR_BOX_AFTER_MS = 400;

/** Longer than a reply typed at a prompt (the board's limit), since a chat message may be a pasted
 *  page; bounded because it is typed into a terminal whole. */
export const CHAT_MAX_CHARS = 20_000;

/** The 409 `reason` when the session is waiting on a dialog: a question, or a permission prompt.
 *  Nothing was typed. */
export const CHAT_DIALOG_OPEN = "dialog-open";

/** The 409 `reason` when the dialog opened between the two writes: the message IS in the session's
 *  input box, and its Enter was withheld. A different fact from `dialog-open`, and the client must
 *  not treat it as one — offering the draft again would type the message a second time on top of
 *  the first, and the next Enter would submit both. */
export const CHAT_TYPED_NOT_SENT = "typed-not-sent";

/** The 409 `reason` when the terminal went between the two writes: whether the message is still in
 *  an input box depends on whether the session lives on, which the host cannot tell. */
export const CHAT_MAY_BE_TYPED = "may-be-typed";

/** How one send ended, as the chat shows it. `dialog`: refused, a dialog is open and nothing was
 *  typed. `typed`: typed into the input box but not submitted, because a dialog opened first — it
 *  has to be finished in the terminal. `lost`: the terminal went before the Enter, so the draft is
 *  kept. `failed`: it did not reach the session, or the host could
 *  not be asked. */
export type ChatSendOutcome = "sent" | "dialog" | "typed" | "lost" | "failed";
