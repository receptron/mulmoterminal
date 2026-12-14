// Which session the Files pane's strip of reply files (#4033) is about, or null to show none. Only the
// cell the pane has actually moved to, on this machine, at the directory its tree is rooted at: when
// a re-root could not be saved out of, the pane stays on the old cell while the grid already selects
// the new one, and that cell's files must not appear over the old tree.
export interface ReplyStripState {
  /** The cell the grid selects for the pane — the enlarged one, else the one the pane is on. */
  paneCellUid: number | null;
  /** The cell the pane has moved to. */
  paneUid: number | null;
  /** The directory the pane's tree is rooted at, null before it first opened. */
  paneCwd: string | null;
  /** The remote host the pane is rooted for, null for this machine. */
  paneHost: string | null;
  /** The selected cell's directory and its session on this machine (null for a remote cell). */
  paneCellCwd: string | null;
  paneCellSessionId: string | null;
}

export function replyStripSession(state: ReplyStripState): string | null {
  if (state.paneCellUid === null || state.paneCellUid !== state.paneUid) return null;
  if (state.paneHost !== null || state.paneCwd === null || state.paneCwd !== state.paneCellCwd) return null;
  return state.paneCellSessionId;
}
