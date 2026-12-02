// Which history step a key press asks for: Cmd/Ctrl+Z undoes, Shift with it or Ctrl+Y redoes.
// Inside a field the browser's own undo of the typing is left alone. Pure.

export type HistoryStep = "undo" | "redo";

export interface HistoryKey {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  /** The press landed in something the user types into. */
  inField: boolean;
}

export function historyStepOf(press: HistoryKey): HistoryStep | null {
  if (press.inField || press.altKey || !(press.metaKey || press.ctrlKey)) return null;
  const key = press.key.toLowerCase();
  if (key === "z") return press.shiftKey ? "redo" : "undo";
  if (key === "y" && press.ctrlKey && !press.shiftKey) return "redo";
  return null;
}

/** Whether `target` takes typing: an input, a text area, a select or an editable element. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return true;
  return target.isContentEditable || target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

// What takes focus by itself when pressed. The card (tabindex -1) is left out: it is what gets focus otherwise.
const OWN_FOCUS = 'input, textarea, select, button, a[href], [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])';

/** Whether a press on `target` gives focus to something of its own, so the card should not take it. */
export function pressFocusesItself(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(OWN_FOCUS) !== null;
}
