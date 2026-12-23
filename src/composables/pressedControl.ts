// The control whose press is being handled: what it asks for is emitted and applied before the press returns, so whoever
// applies it can tell a press from a shortcut, and that control from another one that has focus.
let pressed: EventTarget | null = null;

export const pressedControl = (): EventTarget | null => pressed;

/** Runs `ask` for a press on the control `event` is handled on. */
export function pressing(event: Event, ask: () => void): void {
  pressed = event.currentTarget;
  try {
    ask();
  } finally {
    pressed = null;
  }
}
