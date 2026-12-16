// Whether a terminal that just mounted may take keyboard focus (#4072). A mount is not always the
// user's doing: a sort that reorders the grid brings a cell onto the page by itself, and taking focus
// then sends the next key the user types to a terminal they never chose. So a mount yields to
// whatever the user is typing into: another terminal, or a text field. Anything else (the page body,
// a button that turned the page) is left by the mount.

/** What the attach needs to know about the focused element, read from the DOM by its caller. */
export interface FocusedElementFacts {
  tagName: string;
  classNames: readonly string[];
  /** The `type` of an input element, lower case; null for any other element. */
  inputType: string | null;
  contentEditable: boolean;
  /** Inside the terminal being attached: its own input, refocused on a remount. */
  insideThisTerminal: boolean;
}

const XTERM_INPUT_CLASS = "xterm-helper-textarea";
// Input types that hold no text: clicking one is not typing.
const NON_TEXT_INPUT_TYPES = ["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"];

const isTextEntry = (facts: FocusedElementFacts): boolean => {
  const tag = facts.tagName.toUpperCase();
  if (tag === "TEXTAREA" || facts.contentEditable) return true;
  return tag === "INPUT" && !NON_TEXT_INPUT_TYPES.includes(facts.inputType ?? "text");
};

export function attachMayTakeFocus(focused: FocusedElementFacts | null): boolean {
  if (focused === null || focused.insideThisTerminal) return true;
  return !focused.classNames.includes(XTERM_INPUT_CLASS) && !isTextEntry(focused);
}
