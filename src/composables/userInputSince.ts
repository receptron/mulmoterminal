// Whether the user has done anything in the page since a moment: a key, a press, or the start of
// IME composition, which a text box's model does not see until the word is committed.
// Asked by a decision taken on the user's behalf, which must give way to anything they began.
const USER_INPUT_EVENTS = ["keydown", "pointerdown", "compositionstart"] as const;

export interface UserInputWatch {
  touched: () => boolean;
  stop: () => void;
}

export function watchUserInput(target: EventTarget = window): UserInputWatch {
  let touched = false;
  const touch = (): void => {
    touched = true;
  };
  USER_INPUT_EVENTS.forEach((name) => target.addEventListener(name, touch, { capture: true }));
  return {
    touched: () => touched,
    stop: () => USER_INPUT_EVENTS.forEach((name) => target.removeEventListener(name, touch, { capture: true })),
  };
}
