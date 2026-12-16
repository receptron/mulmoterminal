import { attachMayTakeFocus, type FocusedElementFacts } from "./attachFocusRule";

const focusedElementFacts = (terminalHost: HTMLElement): FocusedElementFacts | null => {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || el === document.body) return null;
  return {
    tagName: el.tagName,
    classNames: Array.from(el.classList),
    inputType: el instanceof HTMLInputElement ? el.type.toLowerCase() : null,
    contentEditable: el.isContentEditable,
    insideThisTerminal: terminalHost.contains(el),
  };
};

/** Whether a terminal mounting into `terminalHost` may take focus from whatever holds it now. */
export const focusMayMoveToTerminal = (terminalHost: HTMLElement): boolean => attachMayTakeFocus(focusedElementFacts(terminalHost));
