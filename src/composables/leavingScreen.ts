// Whether going from the screen in front to the grid can lose something the user entered there.
//
// What is in a field cannot be told from outside: a plugin's view replaces its inputs, an embedded page reports nothing. Nor
// can what a screen still has when it is opened again. So this asks only whether anything was entered in the screen, and
// errs towards keeping it in front.
import { activeField, closestAcrossRoots, originOf } from "./shadowFields";

/** What App.vue puts beside the grid. A screen goes from there when it is left, or is only hidden with what is in it. */
const SCREEN = "#app > *";
// The top bar and the launch panel are the grid's own. What is typed to a terminal beside a collection is in its session, which
// goes on, and a reply on the GitHub board is kept (boardReplyState.ts).
const NOT_THE_SCREEN = "[data-grid-view], .xterm-helper-textarea, [data-testid='board-cell-reply']";

const entered = new WeakSet<Element>();

/** Also told by an editor that takes keys itself, for which there is no `input` event. */
export function noteEntered(where: Element): void {
  const screen = where.closest(NOT_THE_SCREEN) === null ? where.closest(SCREEN) : null;
  if (screen) entered.add(screen);
}

/** Whether something was entered in this screen since it was made. */
export const enteredIn = (screen: Element): boolean => entered.has(screen);

// A form goes when it is saved or cancelled, so a field still there was not. A screen whose forms go with its page is marked.
const FORM_LOST_BY_LEAVING = "[data-asks-before-leaving]";
const formFields = new Set<Element>();
function noteFormField(field: Element): void {
  const form = field.closest("form, [role='dialog']");
  if (form && closestAcrossRoots(form, FORM_LOST_BY_LEAVING)) formFields.add(field);
}
export function halfFilledForm(): boolean {
  [...formFields].filter((field) => !field.isConnected).forEach((field) => formFields.delete(field));
  return formFields.size > 0;
}

function noteField(event: Event, field: EventTarget | null): void {
  if (event.target instanceof Element) noteEntered(event.target);
  if (field instanceof Element) noteFormField(field);
}

// A date sends no `input` until it is whole, so what is typed in a field counts by its keys too. The arrows step a date.
const FIELD = "input, textarea, select, [contenteditable]";
const DATE = ["date", "datetime-local", "month", "week", "time"].map((type) => `input[type="${type}"]`).join();
const entersIn = (field: Element, { key, ctrlKey, metaKey, altKey }: KeyboardEvent): boolean =>
  field.matches(FIELD) && !ctrlKey && !metaKey && !altKey && (key.length === 1 || (field.matches(DATE) && ["ArrowUp", "ArrowDown"].includes(key)));
window.addEventListener(
  "keydown",
  (event) => {
    if (!(event instanceof KeyboardEvent)) return; // a browser filling in a form sends one without a key
    const field = originOf(event);
    if (field instanceof Element && entersIn(field, event)) noteField(event, field);
  },
  { capture: true, passive: true },
);
window.addEventListener("input", (event) => noteField(event, originOf(event)), { capture: true, passive: true });
// What is typed in an embedded page is not heard here. That it took the keyboard is: the window loses it.
window.addEventListener("blur", () => {
  setTimeout(() => {
    const { activeElement } = document;
    if (activeElement && activeField()?.matches("iframe")) noteEntered(activeElement);
  });
});

export const leavingLosesInput = (): boolean =>
  [...document.querySelectorAll<HTMLElement>(SCREEN)].some((screen) => entered.has(screen) && screen.style.display !== "none");
