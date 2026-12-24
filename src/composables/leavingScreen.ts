// Whether going from the screen in front to the grid can lose something the user entered there (#4320).
//
// What is in a field cannot be told from outside: a plugin's view replaces its inputs, an embedded page reports nothing. So
// this asks only whether anything was entered since the screen came in front, and errs towards keeping the screen.
import { router } from "../router";
import { innermostFocused } from "../utils/shadowDom";
import { screenInFront } from "./gridCover";

/** On the root of a screen that is only hidden when it is closed, while it is in front: leaving it loses nothing. */
const KEPT_IN_FRONT = "[data-kept-in-front]";
// The top bar and the launch panel are the grid's own; the palette's search is over any screen. What is typed to a terminal
// beside a collection is in its session, which goes on.
const NOT_THE_SCREEN = "[data-grid-view], [data-testid='command-palette'], .xterm-helper-textarea";

let entered = false;

/** Collections and feeds are one screen, which shows a record of either in the same view. */
const screenOf = (path: string): string => (path.split("/")[1] ?? "").replace("feeds", "collections");
router.afterEach((to, from, failure) => {
  if (!failure && screenOf(to.path) !== screenOf(from.path)) entered = false;
});

window.addEventListener(
  "input",
  ({ target }) => {
    if (target instanceof Element && target.closest(NOT_THE_SCREEN) === null) entered = screenInFront.value;
  },
  { capture: true, passive: true },
);
// What is typed in an embedded page is not heard here. That it took the keyboard is: the window loses it.
window.addEventListener("blur", () => {
  setTimeout(() => {
    const { activeElement } = document;
    if (activeElement && innermostFocused(activeElement).matches("iframe")) entered = screenInFront.value;
  });
});

export const leavingLosesInput = (): boolean => entered && document.querySelector(KEPT_IN_FRONT) === null;
