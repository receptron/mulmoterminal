import { attachMayTakeFocus } from "./sortEntrantFocus";

// A focus asked for before the terminal exists (a jump to a remote cell still waiting for its host
// list) is the user's latest choice, so its attach takes the keyboard whatever holds it (#4097).
// It stands only while the keyboard is still where it was when asked (opening the palette moves it), and
// until the user's next key or pointer press: typing on, or clicking, is a newer choice. Presses in the
// task that made the request (the jump's own key) do not count.
let focusAskedBeforeAttach: string | null = null;
let focusWhenAsked: Element | null = null;
let pressesCount = false;
let listening = false;

const onPress = (): void => {
  if (pressesCount) focusAskedBeforeAttach = null;
};
const listenForPresses = (): void => {
  if (listening) return;
  listening = true;
  document.addEventListener("keydown", onPress, { capture: true });
  document.addEventListener("pointerdown", onPress, { capture: true });
};

/** Record a focus request; one for a slot not attached yet is kept for its attach, any other clears it. */
export function noteFocusRequest(key: string, attached: boolean): void {
  focusAskedBeforeAttach = attached ? null : key;
  if (attached) return;
  focusWhenAsked = document.activeElement;
  listenForPresses();
  pressesCount = false;
  setTimeout(() => (pressesCount = true), 0);
}

/** Whether an attach takes the keyboard, consuming every hold and request aimed at it. */
export function attachTakesFocus(key: string, host: HTMLElement, heldUnrevealed: boolean): boolean {
  const asked = focusAskedBeforeAttach === key && document.activeElement === focusWhenAsked;
  if (focusAskedBeforeAttach === key) focusAskedBeforeAttach = null;
  const mayTake = attachMayTakeFocus(host);
  return asked || (!heldUnrevealed && mayTake);
}
