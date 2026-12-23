import { ptys } from "./registry.js";
import { tmuxCaptureVisiblePaneAsync, tmuxKeyRouteAsync, tmuxKeyRouteNow } from "../infra/process/tmux.js";
import { keysReachPane, type KeyRoute } from "../infra/process/tmux-key-route.js";
import { parseStyledRows, rowsToScreen } from "./pty/screen-rows.js";

// A permission answer is one digit typed into a pane whose screen was READ, so both ends must be the
// live pane: tmux's own capture of it, and this server's own client on it. Replaying recorded output
// at the current size is not that screen (a resize reflows it, and alternate-screen rows the program
// already discarded come back), so a session without a tmux pane here is never answered.
// Our pty is a tmux CLIENT: it can be switched to another session (prefix + ")"), so its pid must be
// among this session's clients, not read-only, with the pane in no mode and input on.

/** Whether a key written now reaches the program. Null when tmux cannot say. Synchronous and
 *  time-bounded, so it is judged beside the write. */
export const paneTakesKeys = (sessionId: string): boolean | null => {
  const entry = ptys.get(sessionId);
  return entry?.tmux ? keysReachPane(tmuxKeyRouteNow(sessionId), entry.term.pid) : false;
};

/** As `paneTakesKeys`, and the program is the session's own: in a session the user has split, the pane that takes the
 *  keys may be another. */
export const onlyPaneTakesKeys = (sessionId: string): boolean => {
  const entry = ptys.get(sessionId);
  if (!entry?.tmux) return false;
  const route = tmuxKeyRouteNow(sessionId);
  return route.pane?.isOnlyPane === true && keysReachPane(route, entry.term.pid) === true;
};

const clientElsewhere = (route: KeyRoute, clientPid: number): boolean => route.clients !== null && !route.clients.some((client) => client.pid === clientPid);

/** What the session's pane shows, attached here or not, or null when tmux cannot say. For reading only. */
export const visibleScreenText = async (sessionId: string): Promise<string | null> => {
  const styled = await tmuxCaptureVisiblePaneAsync(sessionId);
  return styled === null ? null : rowsToScreen(parseStyledRows(styled)).trimEnd();
};

/** The pane's VISIBLE rows as text (no scrollback, or a menu scrolled off the top would still read
 *  as the last lines), without blocking the server. "" when there is no pane here to answer (no
 *  tmux PTY, or our client is on another session); REJECTS when there is one that keys cannot reach
 *  right now or that cannot be read, which is a read to retry, not a screen with nothing on it. */
export const permissionScreenText = async (sessionId: string): Promise<string> => {
  const entry = ptys.get(sessionId);
  if (!entry?.tmux) return "";
  const route = await tmuxKeyRouteAsync(sessionId);
  if (clientElsewhere(route, entry.term.pid)) return "";
  if (keysReachPane(route, entry.term.pid) !== true) throw new Error(`session ${sessionId}: keys cannot reach the pane right now`);
  const screen = await visibleScreenText(sessionId);
  if (screen === null) throw new Error(`session ${sessionId}: the pane could not be read`);
  return screen;
};
