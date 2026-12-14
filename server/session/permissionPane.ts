import { ptys } from "./registry.js";
import { tmuxCaptureStyledPane, tmuxPaneInModeNow, tmuxSessionClientPidsNow } from "../infra/process/tmux.js";
import { parseStyledRows, rowsToScreen } from "./pty/screen-rows.js";

// A permission answer is one digit typed into a pane whose screen was READ, so both ends must be the
// live pane: tmux's own capture of it, and this server's own client on it. Replaying recorded output
// at the current size is not that screen (a resize reflows it, and alternate-screen rows the program
// already discarded come back), so a session without a tmux pane here is never answered.

// Our pty is a tmux CLIENT, and a client can be switched to another session (prefix + ")") while
// its pty stays ours: a digit written to it would then answer that other session's dialog.
const ourClientIsHere = (sessionId: string, clientPid: number): boolean | null => {
  const pids = tmuxSessionClientPidsNow(sessionId);
  return pids === null ? null : pids.includes(clientPid);
};

/** Whether a key written now reaches the program: a live tmux-backed PTY here whose client is still
 *  on this session, not in a tmux mode (copy-mode takes every key itself). Null when tmux cannot
 *  say. Synchronous, so it is judged beside the write. */
export const paneTakesKeys = (sessionId: string): boolean | null => {
  const entry = ptys.get(sessionId);
  if (!entry?.tmux) return false;
  const here = ourClientIsHere(sessionId, entry.term.pid);
  if (here !== true) return here;
  const inMode = tmuxPaneInModeNow(sessionId);
  return inMode === null ? null : !inMode;
};

/** The pane's VISIBLE rows as text (no scrollback, or a menu scrolled off the top would still read
 *  as the last lines). "" when there is no pane here to answer (no tmux PTY, or our client is on
 *  another session); THROWS when there is one but it cannot be read right now (a tmux mode, tmux
 *  not answering, a failed capture), which is a read to retry, not a screen with nothing on it. */
export const permissionScreenText = (sessionId: string): string => {
  const entry = ptys.get(sessionId);
  if (!entry?.tmux || ourClientIsHere(sessionId, entry.term.pid) === false) return "";
  if (paneTakesKeys(sessionId) !== true) throw new Error(`session ${sessionId}: the pane is in a tmux mode or could not be asked`);
  const styled = tmuxCaptureStyledPane(sessionId, 0);
  if (styled === null) throw new Error(`session ${sessionId}: the pane could not be read`);
  return rowsToScreen(parseStyledRows(styled)).trimEnd();
};
