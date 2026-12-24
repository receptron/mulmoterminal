// Whether the user is still where they asked for something that takes a while: what comes of it takes the screen only
// then (useChatLauncher.ts).
//
// The screen also changes by itself: the office picks a conversation once the config has loaded, an agent's drawing
// enlarges its cell, a page closes up after a cell ends. So a change alone is not a choice, and counts only after the user
// has pressed something.
import type { Ref } from "vue";
import { router } from "../router";
import { tabChoices } from "./collectionChatSessions";
import { activeCollectionNavSurface } from "./collectionSurface";
import { browseRouteSelectedId, currentCollectionChatKey } from "./useCollectionBrowse";
import { officeGrid } from "./officeChats";
import { isGridScreen } from "./officeMode";

export interface OnScreen {
  shown: number;
  /** The screen as the user first pressed something since; null until they do. What it became before that, it became by itself. */
  atPress: string | null;
  /** What had the keyboard at that press: a tile's uid on the grid. */
  typingAtPress: Element | number | null;
  entriesAtPress: number;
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

let tileInUse: Readonly<Ref<number | null>> | null = null;
/** Called by the grid, once, with the tile that last had the keyboard. */
export function noteTileInUse(uid: Readonly<Ref<number | null>>): void {
  tileInUse = uid;
}

const TERMINAL_INPUT = ".xterm-helper-textarea";
const TEXT_FIELD = ['input:not([type="checkbox"]):not([type="radio"])', "textarea", '[contenteditable]:not([contenteditable="false"])'].join();

/** Where the user last went to type: a tile, as its uid, or a text field. */
interface TypingPlace {
  field: Element;
  tile: number | null;
}
let entered: TypingPlace | null = null;
let entries = 0;

// Another screen shows a cell only in a collection's pane, which is not a tile.
const tileOf = (field: Element): number | null => {
  if (!isGridScreen(router.currentRoute.value.name)) return null;
  const uid = field.closest<HTMLElement>("[data-uid]")?.dataset.uid;
  return uid === undefined ? null : Number(uid);
};

/** Read right after something the user did, so that a terminal which takes the keyboard by itself is not where they went. */
function noteTyping(): void {
  const field = document.activeElement;
  if (!field?.matches(TEXT_FIELD)) return;
  const tile = tileOf(field);
  // Beside a collection the chat asked for comes into the pane this terminal is in.
  if (tile === null && field.matches(TERMINAL_INPUT)) return;
  entered = { field, tile };
  entries += 1;
}
["pointerup", "keyup", "click", "input"].forEach((type) => window.addEventListener(type, noteTyping, { capture: true, passive: true }));

const textIn = (field: Element): string =>
  field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : (field.textContent ?? "");
/** A field left with text in it still holds what the user wrote; one sent or emptied is done with. */
const inUse = (field: Element): boolean => field.isConnected && (field === document.activeElement || textIn(field).trim() !== "");

/** What has the keyboard, for telling later whether the user went to type in something else. */
const typingIn = (): Element | number | null => (isGridScreen(router.currentRoute.value.name) ? (tileInUse?.value ?? null) : document.activeElement);

/** An enlarged cell is compared as what is on screen. Pressing beside the tile gone to is not leaving it. */
function typesElsewhere(seen: OnScreen): boolean {
  if (!entered || entries === seen.entriesAtPress) return false;
  if (entered.tile === null) return entered.field !== seen.typingAtPress && inUse(entered.field);
  return officeGrid()?.state.value.expanded === null && entered.tile !== seen.typingAtPress;
}

/** The user is about to do something. What a frame reports to the page is told here: its presses are not heard. */
export function notePress(): void {
  if (unpressed.size === 0) return;
  const now = { atPress: viewNow(), typingAtPress: typingIn(), entriesAtPress: entries };
  unpressed.forEach((seen) => Object.assign(seen, now));
  unpressed.clear();
}
// In capture, so before what the press does. A click can come with no press, from assistive tools, and `popstate` is the
// browser's own back button and swipe.
["pointerdown", "keydown", "click", "popstate"].forEach((type) => window.addEventListener(type, notePress, { capture: true, passive: true }));

export function onScreenNow(): OnScreen {
  const seen: OnScreen = { shown, atPress: null, typingAtPress: null, entriesAtPress: 0 };
  unpressed.add(seen);
  return seen;
}

/** Something asked for this way took the screen: what was asked for before that no longer does. */
export function noteShown(): void {
  shown += 1;
}

export const stillOnScreen = (seen: OnScreen): boolean =>
  shown === seen.shown && (seen.atPress === null || (viewNow() === seen.atPress && !typesElsewhere(seen)));
