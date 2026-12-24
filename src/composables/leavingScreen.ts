// Whether going from the screen in front to the grid can lose something the user entered there (#4320).
//
// What is in a field cannot be told from outside: a plugin's view replaces its inputs, an embedded page reports nothing. Nor
// can what a screen still has when it is opened again. So this asks only whether anything was entered in the screen, and
// errs towards keeping it in front.
import { router } from "../router";
import { innermostFocused } from "../utils/shadowDom";
import { screenInFront } from "./gridCover";

// The top bar and the launch panel are the grid's own; the palette's search is over any screen. What is typed to a terminal
// beside a collection is in its session, which goes on.
const NOT_THE_SCREEN = "[data-grid-view], [data-testid='command-palette'], .xterm-helper-textarea";

/** Collections and feeds are one screen, which shows a record of either in the same view. */
const screenOf = (path: string): string => (path.split("/")[1] ?? "").replace("feeds", "collections");
const screenNow = (): string => screenOf(router.currentRoute.value.path);

/** Where something was last entered, by screen. */
const entered = new Map<string, Element>();
const noteEntered = (where: Element): void => {
  if (screenInFront.value) entered.set(screenNow(), where);
};

// Some screens are only hidden when they are closed, with what is in them. One that was not is a new one now.
router.afterEach((to, from, failure) => {
  const screen = screenOf(to.path);
  if (!failure && screen !== screenOf(from.path) && !entered.get(screen)?.isConnected) entered.delete(screen);
});

window.addEventListener(
  "input",
  ({ target }) => {
    if (target instanceof Element && target.closest(NOT_THE_SCREEN) === null) noteEntered(target);
  },
  { capture: true, passive: true },
);
// What is typed in an embedded page is not heard here. That it took the keyboard is: the window loses it.
window.addEventListener("blur", () => {
  setTimeout(() => {
    const { activeElement } = document;
    if (activeElement && innermostFocused(activeElement).matches("iframe")) noteEntered(activeElement);
  });
});

export const leavingLosesInput = (): boolean => entered.has(screenNow());
