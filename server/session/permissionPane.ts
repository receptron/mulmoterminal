import { ptys } from "./registry.js";
import { tmuxCaptureStyledPane, tmuxPaneInModeNow } from "../infra/process/tmux.js";
import { parseStyledRows, rowsToScreen } from "./pty/screen-rows.js";

// A permission answer is one digit typed into a pane whose screen was READ, so both ends must be the
// live pane: tmux's own capture of it, and this server's own client on it. Replaying recorded output
// at the current size is not that screen (a resize reflows it, and alternate-screen rows the program
// already discarded come back), so a session without a tmux pane here is never answered.

/** Whether a key written now reaches the program: a live tmux-backed PTY here, not in a tmux mode
 *  (copy-mode takes every key itself). Null when tmux cannot say. Synchronous, so it is judged
 *  beside the write. */
export const paneTakesKeys = (sessionId: string): boolean | null => {
  if (!ptys.get(sessionId)?.tmux) return false;
  const inMode = tmuxPaneInModeNow(sessionId);
  return inMode === null ? null : !inMode;
};

/** The pane's VISIBLE rows as text (no scrollback, or a menu scrolled off the top would still read
 *  as the last lines). "" when there is no pane here to answer; THROWS when there is one but it
 *  cannot be read right now (a tmux mode, a failed capture), which is a read to retry, not a
 *  screen with nothing on it. */
export const permissionScreenText = (sessionId: string): string => {
  const takesKeys = paneTakesKeys(sessionId);
  if (takesKeys === false && !ptys.get(sessionId)?.tmux) return "";
  if (takesKeys !== true) throw new Error(`session ${sessionId}: the pane is in a tmux mode or could not be asked`);
  const styled = tmuxCaptureStyledPane(sessionId, 0);
  if (styled === null) throw new Error(`session ${sessionId}: the pane could not be read`);
  return rowsToScreen(parseStyledRows(styled)).trimEnd();
};
