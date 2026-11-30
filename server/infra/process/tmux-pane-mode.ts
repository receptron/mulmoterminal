// What the browser is told about a pane's tmux mode: whether it is in copy-mode (#2207), and whether
// copy-mode has reached the top of the pane's history (#3649), past which the session's conversation
// pane is the only way further back.

export interface PaneModeState {
  inCopyMode: boolean;
  atTop: boolean;
}

/** One probe for both answers. Outside copy-mode tmux prints `scroll_position` as empty. */
export const PANE_MODE_FORMAT = "#{pane_in_mode} #{scroll_position} #{history_size}";

const PANE_MODE_LINE = /^([01]) (\d*) (\d+)$/;

/** Null for anything tmux would not print, so an unreadable answer never takes the banner down. */
export function parsePaneModeState(stdout: string): PaneModeState | null {
  const match = PANE_MODE_LINE.exec(stdout.trim());
  if (!match) return null;
  const [, mode, scrollPosition, historySize] = match;
  const inCopyMode = mode === "1";
  if (inCopyMode && scrollPosition === "") return null;
  return { inCopyMode, atTop: inCopyMode && scrollPosition === historySize };
}

export const samePaneModeState = (a: PaneModeState | undefined, b: PaneModeState): boolean =>
  a !== undefined && a.inCopyMode === b.inCopyMode && a.atTop === b.atTop;
