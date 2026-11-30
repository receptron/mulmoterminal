// What the browser is told about a pane's tmux mode: whether it is in a mode (#2207 — copy-mode in
// practice, where keys stop reaching the program), and whether copy-mode has reached the top of the
// pane's history (#3649), past which the session's conversation pane is the only way further back.

export interface PaneModeState {
  inCopyMode: boolean;
  atTop: boolean;
}

/** One probe for every answer, `|`-separated because `pane_mode` and `scroll_position` are empty
 *  outside a mode. `pane_in_mode` counts the modes the pane is in; `scroll_position` only means
 *  something in copy-mode, which `pane_mode` names. */
export const PANE_MODE_FORMAT = "#{pane_in_mode}|#{pane_mode}|#{scroll_position}|#{history_size}";

const COPY_MODE = "copy-mode";
const DIGITS = /^\d+$/;

/** Null only when even the mode count is unreadable, so an unreadable answer never takes the banner
 *  down. The top is reported only for copy-mode with both numbers readable: another mode (view-mode,
 *  choose-tree) or a tmux that does not know a field keeps the banner working and reports no top. */
export function parsePaneModeState(stdout: string): PaneModeState | null {
  const [modeCount = "", paneMode = "", scrollPosition = "", historySize = ""] = stdout.trim().split("|");
  if (!DIGITS.test(modeCount)) return null;
  const inCopyMode = Number(modeCount) > 0;
  const measurable = paneMode === COPY_MODE && DIGITS.test(scrollPosition) && DIGITS.test(historySize);
  return { inCopyMode, atTop: inCopyMode && measurable && scrollPosition === historySize };
}

export const samePaneModeState = (a: PaneModeState | undefined, b: PaneModeState): boolean =>
  a !== undefined && a.inCopyMode === b.inCopyMode && a.atTop === b.atTop;
