// Whether a chat is over a session that has not had a turn yet.
//
// The chat is drawn over the terminal, and a dialog the agent opens mid-turn is reported by a hook.
// What it shows at startup is not: a login, the trust dialog and an update notice all come before
// the first hook. So until a turn exists, the cell keeps its window onto the terminal open
// (dialogPeek.ts) rather than leave that screen hidden behind an empty conversation.

/** True from the first read until a turn is on the page. A conversation that exists and cannot be
 *  read here (too large, not supported) is not a start: the chat already sends those to the terminal. */
export function sessionStarting(loaded: boolean, status: string | null, turnCount: number): boolean {
  if (!loaded || turnCount > 0) return false;
  return status === "ok" || status === "none" || status === "cleared";
}
