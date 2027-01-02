// What a browser-side text selection means to a full-screen agent that can delete one (#4427). The
// drag never reached the app (#729), so its Backspace took the character before the cursor and left
// the highlighted text. These are the pure rules: whether the selection lies in the input box, and
// which cells to report. The wiring is ./promptSelectionDelete.
import { ANY_MOTION_TRACKING_MODE, type GridCell, wantsMouseReports } from "./mouseReports";

/** xterm's own selection range: 0-based, rows absolute in the buffer, `end.x` exclusive. */
export interface SelectionRange {
  start: { x: number; y: number };
  end: { x: number; y: number };
}

/** The first and last cell a selection covers, 1-based and both inclusive, as a mouse reports them. */
export interface SelectedCells {
  first: GridCell;
  last: GridCell;
}

/** Whether the app ITSELF asked for the mouse. Button tracking proves nothing under tmux, which asks
 *  for it on behalf of every pane (`mouse on`) and answers a drag in a pane that wants none by
 *  entering copy-mode. tmux passes any-motion tracking on only when the pane's own app asked. */
export const appOwnsMouse = (swallowedMouseModes: ReadonlySet<number>): boolean =>
  wantsMouseReports(swallowedMouseModes) && swallowedMouseModes.has(ANY_MOTION_TRACKING_MODE);

// Everything typed is drawn behind a two-column gutter, so only the box's border starts at column 0.
// The top one can carry the session's name further along the row.
const isBoxBorder = (line: string | undefined): boolean => line?.startsWith("──") ?? false;

/** The 0-based rows between the input box's borders, found outward from the cursor, which the app
 *  keeps in the box. Null when either border is missing: the layout is not the one known here. */
export function promptRows(lines: readonly string[], cursorRow: number): { top: number; bottom: number } | null {
  if (isBoxBorder(lines[cursorRow])) return null;
  const above = lines.slice(0, cursorRow).map(isBoxBorder).lastIndexOf(true);
  const below = lines.findIndex((line, row) => row > cursorRow && isBoxBorder(line));
  if (above === -1 || below === -1) return null;
  return { top: above + 1, bottom: below - 1 };
}

/** A selection's cells on the screen, or null when it is empty or reaches outside it. */
export function selectedCells(range: SelectionRange, viewportTop: number, cols: number, rows: number): SelectedCells | null {
  const first: GridCell = { col: range.start.x + 1, row: range.start.y - viewportTop + 1 };
  // An end at column 0 is the end of the row above: nothing of its own row is selected.
  const last: GridCell =
    range.end.x === 0 ? { col: cols, row: range.end.y - viewportTop } : { col: Math.min(range.end.x, cols), row: range.end.y - viewportTop + 1 };
  const isEmpty = last.row < first.row || (last.row === first.row && last.col < first.col);
  if (isEmpty || first.row < 1 || last.row > rows) return null;
  return { first, last };
}

/** Whether every selected cell is in the input box. One in the conversation must not be reported: the
 *  app cannot delete it, and on the keypress it copies it over whatever the clipboard held. */
export function isInPrompt(cells: SelectedCells, lines: readonly string[], cursorRow: number): boolean {
  const box = promptRows(lines, cursorRow);
  return box !== null && cells.first.row - 1 >= box.top && cells.last.row - 1 <= box.bottom;
}

const asPlainSpaces = (text: string): string => text.replaceAll("\u00a0", " ");

/** Whether the selection runs on to the end of its first row, as reported cells would. A column
 *  (Alt+drag) selection of several rows does not, and reporting it would delete text not selected. */
export function isLinearSelection(cells: SelectedCells, selectedText: string, firstRowRest: string): boolean {
  if (cells.first.row === cells.last.row) return true;
  return asPlainSpaces(selectedText).startsWith(asPlainSpaces(firstRowRest).trimEnd());
}
