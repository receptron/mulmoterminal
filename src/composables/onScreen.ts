// Whether the user is still where they asked for something that takes a while: what comes of it takes the screen only
// then (useChatLauncher.ts).
//
// The screen also changes by itself: the office picks a conversation once the config has loaded, an agent's drawing
// enlarges its cell, a page closes up after a cell ends. So a change alone is not a choice, and counts only after the user
// has pressed something.
import { router } from "../router";
import { officeGrid } from "./officeChats";
import { isGridScreen } from "./officeMode";

export interface OnScreen {
  shown: number;
  /** The screen as the user first pressed something since; null until they do. What it became before that, it became by itself. */
  atPress: string | null;
}

let shown = 0;
const unpressed = new Set<OnScreen>();

/** The screen, down to the conversation, report or record it names, and what the grid shows. The page only of the tiles: it
 *  is not on screen behind an enlarged cell. A grid's own query is a link into it, dropped once followed. */
function viewNow(): string {
  const { name, fullPath } = router.currentRoute.value;
  const grid = officeGrid()?.state.value;
  const cells = grid?.expanded === null ? { page: grid.page } : { expanded: grid?.expanded };
  return JSON.stringify([isGridScreen(name) ? name : fullPath, cells]);
}

function notePress(): void {
  if (unpressed.size === 0) return;
  const view = viewNow();
  unpressed.forEach((seen) => (seen.atPress = view));
  unpressed.clear();
}
// In capture, so before what the press does. A click can come with no press, from assistive tools, and `popstate` is the
// browser's own back button and swipe.
["pointerdown", "keydown", "click", "popstate"].forEach((type) => window.addEventListener(type, notePress, { capture: true, passive: true }));

export function onScreenNow(): OnScreen {
  const seen: OnScreen = { shown, atPress: null };
  unpressed.add(seen);
  return seen;
}

/** Something asked for this way took the screen: what was asked for before that no longer does. */
export function noteShown(): void {
  shown += 1;
}

export const stillOnScreen = (seen: OnScreen): boolean => shown === seen.shown && (seen.atPress === null || viewNow() === seen.atPress);
