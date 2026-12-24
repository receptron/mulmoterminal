// Whether the user is still where they asked for something that takes a while: what comes of it takes the screen only
// then (useChatLauncher.ts).
//
// The screen also changes by itself: the office picks a conversation once the config has loaded, an agent's drawing
// enlarges its cell, a page closes up after a cell ends. So a change alone is not a choice, and counts only after the user
// has pressed something.
import { router } from "../router";
import { tabChoices } from "./collectionChatSessions";
import { activeCollectionNavSurface } from "./collectionSurface";
import { browseRouteSelectedId, currentCollectionChatKey } from "./useCollectionBrowse";
import { officeGrid } from "./officeChats";
import { isGridScreen } from "./officeMode";
import { typesElsewhere, typesInCell, typesInLentTerminal, typingMark, type TypingMark } from "./typingPlace";

export interface OnScreen {
  shown: number;
  /** The screen as the user first pressed something since; null until they do. What it became before that, it became by itself. */
  atPress: string | null;
  typingAtPress: TypingMark | null;
}

let shown = 0;
const unpressed = new Set<OnScreen>();

/** The collection or feed open on screen and the record open in it, neither of which need be in the address: a pane beside a
 *  cell has no address, and a record never has. */
function openCollection(): unknown {
  const pane = activeCollectionNavSurface();
  return pane ? [pane.isFeedRoute(), pane.routeSlug(), pane.routeSelectedId()] : browseRouteSelectedId();
}

/** What the grid shows. The page only of the tiles: it is not on screen behind an enlarged cell. Nothing while another screen
 *  covers it: a session placed behind that one changes the grid, which is not the user going elsewhere. */
function gridShows(name: unknown): unknown {
  const grid = officeGrid()?.state.value;
  if (!isGridScreen(name)) return null;
  return grid?.expanded === null ? { page: grid.page } : { expanded: grid?.expanded };
}

/** All the user can have gone to: the address, what the grid shows, the open collection, and the chat picked in a collection's
 *  pane. A grid's own query is a link into it, dropped once followed. */
function viewNow(): string {
  const { name, fullPath } = router.currentRoute.value;
  const filingKey = currentCollectionChatKey();
  return JSON.stringify([isGridScreen(name) ? name : fullPath, gridShows(name), openCollection(), filingKey, tabChoices(filingKey)]);
}

/** The user is about to do something. What a frame reports to the page is told here: its presses are not heard. */
export function notePress(): void {
  if (unpressed.size === 0) return;
  const now = { atPress: viewNow(), typingAtPress: typingMark() };
  unpressed.forEach((seen) => Object.assign(seen, now));
  unpressed.clear();
}
// In capture, so before what the press does. A click can come with no press, from assistive tools, and `popstate` is the
// browser's own back button and swipe.
["pointerdown", "keydown", "click", "popstate"].forEach((type) => window.addEventListener(type, notePress, { capture: true, passive: true }));

export function onScreenNow(): OnScreen {
  const seen: OnScreen = { shown, atPress: null, typingAtPress: null };
  unpressed.add(seen);
  return seen;
}

/** Something asked for this way took the screen: what was asked for before that no longer does. */
export function noteShown(): void {
  shown += 1;
}

export const stillOnScreen = (seen: OnScreen): boolean =>
  shown === seen.shown && (seen.atPress === null || viewNow() === seen.atPress) && !(seen.typingAtPress && typesElsewhere(seen.typingAtPress));

/** The same for a launch from the panel, which takes the user out of the screen they are on. The panel is outside every
 *  terminal, so typing in any of them since is going there: the one used last, and the one beside a collection. */
export const stillWaitingFor = (seen: OnScreen): boolean =>
  stillOnScreen(seen) && !(seen.typingAtPress && (typesInCell(seen.typingAtPress) || typesInLentTerminal(seen.typingAtPress)));
