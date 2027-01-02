// Backspace / Delete on text selected in a full-screen agent's input box (#4427): the xterm-facing
// half of ./promptSelection. The selection stays the browser's until the key is pressed, and only
// then is the app told of it.
import type { Terminal } from "@xterm/xterm";
import { dragReportSequences } from "./mouseReports";
import { appOwnsMouse, isInPrompt, isLineByLineSelection, selectedCells, type BufferRow, type SelectedCells } from "./promptSelection";

const DELETE_KEY_BYTES: ReadonlyMap<string, string> = new Map([
  ["Backspace", "\x7f"],
  ["Delete", "\x1b[3~"],
]);

export type DeleteKeyEvent = Pick<KeyboardEvent, "type" | "key" | "ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "isComposing" | "preventDefault">;

function deleteBytesFor(e: DeleteKeyEvent): string | undefined {
  if (e.type !== "keydown" || e.isComposing) return undefined;
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return undefined;
  return DELETE_KEY_BYTES.get(e.key);
}

const screenLines = (term: Terminal): string[] => {
  const buffer = term.buffer.active;
  return Array.from({ length: term.rows }, (_, row) => buffer.getLine(buffer.viewportY + row)?.translateToString(true) ?? "");
};

const rowReader =
  (term: Terminal) =>
  (y: number): BufferRow | undefined => {
    const line = term.buffer.active.getLine(y);
    return line && { isWrapped: line.isWrapped, text: (from, to) => line.translateToString(true, from, to) };
  };

function selectedPromptCells(term: Terminal): SelectedCells | null {
  const range = term.getSelectionPosition();
  const buffer = term.buffer.active;
  if (!range || buffer.type !== "alternate") return null;
  const cells = selectedCells(range, buffer.viewportY, term.cols, term.rows);
  if (!cells || !isInPrompt(cells, screenLines(term), buffer.cursorY)) return null;
  return isLineByLineSelection(range, term.getSelection(), rowReader(term)) ? cells : null;
}

/** Answers like xterm's custom key handler: false when the key was handled here. */
export function makePromptSelectionDeleteHandler(
  term: Terminal,
  swallowedMouseModes: ReadonlySet<number>,
  send: (data: string) => void,
): (e: DeleteKeyEvent) => boolean {
  return (e) => {
    const keyBytes = deleteBytesFor(e);
    if (keyBytes === undefined || !term.hasSelection() || !appOwnsMouse(swallowedMouseModes)) return true;
    const cells = selectedPromptCells(term);
    if (!cells) return true;
    e.preventDefault();
    const { press, motion, release } = dragReportSequences(cells.first, cells.last);
    // The key goes BEFORE the release: Claude Code copies a selection when the button comes up, which
    // would put the deleted text over whatever the clipboard held.
    [press, motion, keyBytes, release].forEach(send);
    term.clearSelection();
    return false;
  };
}
