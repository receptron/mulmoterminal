// Which conversations run in MulmoOffice, and what each is told once about working there.
//
// Office mode is the browser's way of showing a session, so the browser says which sessions it
// shows that way. The words below reach the agent with the user's next message, as context a hook
// adds (routes/office-document-routes.ts): none of it is a line in the chat.
//
// Kept in memory. After a restart the browser says again, and a conversation is told again, which
// costs a few lines of context and nothing else.

/** Whether each office conversation has been told. */
const told = new Map<string, boolean>();

export const OFFICE_INTRO = [
  "[MulmoOffice] This conversation runs in MulmoOffice. The user works with documents, not with files and folders, and finds what you make in a list of their documents.",
  "- When asked to write something (an article, a report, a letter, a plan), make it with the presentDocument tool, passing the whole text inline as `markdown`. That saves it among the user's documents. Do not write it to a file yourself first, and do not choose a folder for it.",
  "- For a table or a calculation use presentSpreadsheet, and for slides presentMulmoScript, in the same way.",
  "- To revise a document made here, edit its file in place where the tool saved it. The pane reloads it by itself.",
  "- The one exception: when the user names an existing file of their own to work on, work on that file where it is.",
].join("\n");

/** The browser shows `sessionId` in office mode. */
export function noteOfficeSession(sessionId: string): void {
  if (!told.has(sessionId)) told.set(sessionId, false);
}

/** The session moved to another conversation (a `/clear`, a `/resume`), which has not been told. */
export function resetOfficeIntro(sessionId: string): void {
  if (told.has(sessionId)) told.set(sessionId, false);
}

/** What to add to the message being sent in `sessionId`: the introduction, until it is delivered. */
export const officeIntroFor = (sessionId: string): string => (told.get(sessionId) === false ? OFFICE_INTRO : "");

/** The introduction reached the conversation. */
export function officeIntroDelivered(sessionId: string): void {
  if (told.has(sessionId)) told.set(sessionId, true);
}
