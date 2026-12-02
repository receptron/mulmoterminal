// Which conversations run in MulmoOffice, and what each is told once about working there.
//
// Office mode is the browser's way of showing a session, so the browser says which sessions it
// shows that way. The words below reach the agent with the user's next message, as context a hook
// adds (routes/office-document-routes.ts): none of it is a line in the chat.
//
// Kept in memory. After a restart the browser says again, and a conversation is told again, which
// costs a few lines of context and nothing else.

/** Whether each office conversation has been told, and which conversation of the session that is:
 *  a move (`/clear`, `/resume`) starts the next generation. */
interface IntroState {
  told: boolean;
  generation: number;
}
const intros = new Map<string, IntroState>();

export const OFFICE_INTRO = [
  "[MulmoOffice] This conversation runs in MulmoOffice. The user works with documents, not with files and folders, and finds what you make in a list of their documents.",
  "- When asked to write something (an article, a report, a letter, a plan), make it with the presentDocument tool, passing the whole text inline as `markdown`. That saves it among the user's documents. Do not write it to a file yourself first, and do not choose a folder for it.",
  "- For a table or a calculation use presentSpreadsheet, and for slides presentMulmoScript, in the same way.",
  "- To revise a document made here, edit its file in place where the tool saved it. The pane reloads it by itself.",
  "- The one exception: when the user names an existing file of their own to work on, work on that file where it is.",
].join("\n");

/** The browser shows `sessionId` in office mode. */
export function noteOfficeSession(sessionId: string): void {
  if (!intros.has(sessionId)) intros.set(sessionId, { told: false, generation: 0 });
}

/** The session moved to another conversation (a `/clear`, a `/resume`), which has not been told. */
export function resetOfficeIntro(sessionId: string): void {
  const state = intros.get(sessionId);
  if (state) intros.set(sessionId, { told: false, generation: state.generation + 1 });
}

export interface OfficeIntro {
  text: string;
  /** The introduction reached the conversation it was read for. */
  delivered: () => void;
}

/** What to add to the message being sent in `sessionId`: the introduction, until it is delivered.
 *  Delivery counts only for the conversation it was read in: an answer that goes out after a move
 *  was for the conversation before it, and the new one still has to be told. */
export function officeIntroFor(sessionId: string): OfficeIntro {
  const state = intros.get(sessionId);
  if (!state || state.told) return { text: "", delivered: () => undefined };
  const { generation } = state;
  return {
    text: OFFICE_INTRO,
    delivered: () => {
      if (intros.get(sessionId)?.generation === generation) intros.set(sessionId, { told: true, generation });
    },
  };
}
