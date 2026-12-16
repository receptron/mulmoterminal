import { attachMayTakeFocus } from "./sortEntrantFocus";

// A focus asked for before the terminal exists (a jump to a remote cell still waiting for its host
// list) is the user's latest choice, so its attach takes the keyboard whatever holds it (#4097).
let focusAskedBeforeAttach: string | null = null;

/** Record a focus request; one for a slot not attached yet is kept for its attach, any other clears it. */
export function noteFocusRequest(key: string, attached: boolean): void {
  focusAskedBeforeAttach = attached ? null : key;
}

/** Whether an attach takes the keyboard, consuming every hold and request aimed at it. */
export function attachTakesFocus(key: string, host: HTMLElement, heldUnrevealed: boolean): boolean {
  const asked = focusAskedBeforeAttach === key;
  if (asked) focusAskedBeforeAttach = null;
  const mayTake = attachMayTakeFocus(host);
  return asked || (!heldUnrevealed && mayTake);
}
