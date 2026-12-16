import { attachMayTakeFocus } from "./sortEntrantFocus";

// A focus asked for before the terminal exists (a jump to a remote cell still waiting for its host
// list) is the user's latest choice, so its attach takes the keyboard whatever holds it (#4097).
// It stands while the keyboard is still where it was when asked (opening the palette, or focusing
// another terminal, moves it) and until the user's next key or pointer press: typing on, or clicking,
// is a newer choice. Presses are watched on window capture because grid shortcuts claim their keys
// there and stop them before the document sees them. Presses in the task that made the request (the
// jump's own key) do not count. Re-focusing the terminal that already has the keyboard (the zoom
// retry) moves nothing, so it leaves the request standing.
type Request = { key: string; focusWhenAsked: Element | null; pressesCount: boolean };
let request: Request | null = null;
let listening = false;

const onPress = (): void => {
  if (request?.pressesCount) request = null;
};
const listenForPresses = (): void => {
  if (listening) return;
  listening = true;
  window.addEventListener("keydown", onPress, { capture: true });
  window.addEventListener("pointerdown", onPress, { capture: true });
};

/** Keep a focus request for a slot that has not attached yet; a later one replaces it. */
export function noteFocusRequestBeforeAttach(key: string): void {
  listenForPresses();
  const made: Request = { key, focusWhenAsked: document.activeElement, pressesCount: false };
  request = made;
  setTimeout(() => (made.pressesCount = true), 0);
}

// The holds are consumed even when a request wins: they belong to this first attach, and a held one
// left behind would hold the next, unrelated attach of the same tile.
export function attachTakesFocus(key: string, host: HTMLElement, heldUnrevealed: boolean): boolean {
  const standing = request?.key === key ? request : null;
  if (standing) request = null;
  const asked = standing !== null && document.activeElement === standing.focusWhenAsked;
  const mayTake = attachMayTakeFocus(host);
  return asked || (!heldUnrevealed && mayTake);
}
