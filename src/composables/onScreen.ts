// Whether the user is still where they asked for something that takes a while: what comes of it takes the screen only
// then (useChatLauncher.ts).
//
// The screen also changes by itself: the office picks a conversation once the config has loaded, an agent's drawing
// enlarges its cell, a page closes up after a cell ends. So a change alone is not a choice, and counts only when the user
// has pressed something since.
import { router } from "../router";
import { officeGrid } from "./officeChats";
import { isGridScreen } from "./officeMode";

export interface OnScreen {
  presses: number;
  shown: number;
  view: string;
}

let presses = 0;
let shown = 0;
// `popstate` is the browser's own back button and swipe, which the page sees no press for.
["pointerdown", "keydown", "popstate"].forEach((type) => window.addEventListener(type, () => (presses += 1), { capture: true, passive: true }));

/** The screen, down to the conversation, report or record it names, and what the grid shows. The page only of the tiles: it
 *  is not on screen behind an enlarged cell. A grid's own query is a link into it, dropped once followed. */
function viewNow(): string {
  const { name, fullPath } = router.currentRoute.value;
  const grid = officeGrid()?.state.value;
  const cells = grid?.expanded === null ? { page: grid.page } : { expanded: grid?.expanded };
  return JSON.stringify([isGridScreen(name) ? name : fullPath, cells]);
}

export const onScreenNow = (): OnScreen => ({ presses, shown, view: viewNow() });

/** Something asked for this way took the screen: what was asked for before that no longer does. */
export function noteShown(): void {
  shown += 1;
}

export const stillOnScreen = (seen: OnScreen): boolean => shown === seen.shown && (presses === seen.presses || viewNow() === seen.view);
