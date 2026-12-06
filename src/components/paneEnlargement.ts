// A cell the grid enlarged only so a pane could be shown — a drawing, an agent's pane command, the
// unread-canvas chip on a tile — gives the enlargement back once nothing it was made for is on screen.
// Left enlarged, closing the Canvas kept the roster beside the cell, and the terminal stayed at the
// width it had next to the pane instead of the one it had before.
//
// Only that enlargement. One the user made, or moved since, is theirs: a zoom that changes to any
// other cell (or collapses) drops the mark for good.

/** What the mark becomes when the enlarged cell changes: kept only while that cell is still the marked one. */
export function keptPaneEnlargement(enlargedForPane: number | null, expandedUid: number | null): number | null {
  return enlargedForPane !== null && enlargedForPane === expandedUid ? enlargedForPane : null;
}

export interface PaneEnlargementState {
  /** The cell enlarged only to show a pane, or null. */
  enlargedForPane: number | null;
  expandedUid: number | null;
  /** A right pane is still showing on the enlarged cell. */
  paneShown: boolean;
  /** An agent's checklist is still over the enlarged cell. */
  checkShown: boolean;
}

/** After a pane or a checklist closes: whether to put the grid back as it was before the pane came. */
export function givesBackEnlargement(state: PaneEnlargementState): boolean {
  return state.enlargedForPane !== null && state.enlargedForPane === state.expandedUid && !state.paneShown && !state.checkShown;
}
