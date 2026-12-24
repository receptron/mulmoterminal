// Where the user has gone to type, for telling whether they are still where they asked for something (onScreen.ts).
//
// Only what follows from something they do counts: a terminal also takes the keyboard by itself, when a remote host answers
// late for example.
import type { Ref } from "vue";
import { router } from "../router";
import { officeGrid } from "./officeChats";
import { isGridScreen } from "./officeMode";
import { closestThroughShadow, containsThroughShadow, innermostFocused } from "../utils/shadowDom";

/** What had the keyboard at a moment, to compare with what is gone to after it. */
export interface TypingMark {
  tile: number | null;
  field: Element | null;
  at: number;
}

let tileInUse: Readonly<Ref<number | null>> | null = null;
/** Called by the grid, once, with the tile that last had the keyboard. */
export function noteTileInUse(uid: Readonly<Ref<number | null>>): void {
  tileInUse = uid;
}

let count = 0;
let lastTile: { uid: number; at: number } | null = null;
/** The text fields outside the tiles. All of them: a reply left in one is lost with the screen, whatever is gone to next. */
const fields = new Map<Element, { at: number; edited: boolean }>();

const TERMINAL_INPUT = ".xterm-helper-textarea";
const TYPED_INPUTS = ["text", "search", "url", "email", "tel", "password", "number"].map((type) => `input[type="${type}"]`);
const TEXT_FIELD = ["input:not([type])", ...TYPED_INPUTS, "textarea", '[contenteditable]:not([contenteditable="false"])'].join();

// Another screen shows a cell only in a collection's pane, which is not a tile.
const tileOf = (field: Element): number | null => {
  if (!isGridScreen(router.currentRoute.value.name)) return null;
  const uid = closestThroughShadow(field, "[data-uid]")?.getAttribute("data-uid") ?? null;
  return uid === null ? null : Number(uid);
};

function noteField(event: Event, edits: boolean): void {
  const [target] = event.composedPath();
  if (!(target instanceof Element) || !target.matches(TEXT_FIELD)) return;
  count += 1;
  const uid = tileOf(target);
  if (uid !== null) lastTile = { uid, at: count };
  // Beside a collection the chat asked for comes into the pane this terminal is in.
  if (uid !== null || target.matches(TERMINAL_INPUT)) return;
  [...fields.keys()].filter((field) => !field.isConnected).forEach((field) => fields.delete(field));
  fields.set(target, { at: count, edited: edits || fields.get(target)?.edited === true });
}

// Until the browser is done with what the user did: the keyboard moves after the event itself, or once Vue has rendered.
let acting = 0;
function noteAct(): void {
  acting += 1;
  setTimeout(() => (acting -= 1));
}
const onWindow = (type: string, heard: (event: Event) => void) => window.addEventListener(type, heard, { capture: true, passive: true });
["pointerdown", "mousedown", "keydown", "click"].forEach((type) => onWindow(type, noteAct));
onWindow("focusin", (event) => {
  if (acting > 0) noteField(event, false);
});
onWindow("keydown", (event) => noteField(event, false));
onWindow("input", (event) => noteField(event, true));

const focusedField = (): Element | null => document.activeElement && innermostFocused(document.activeElement);

const textIn = (field: Element): string =>
  field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : (field.textContent ?? "");

export const typingMark = (): TypingMark => ({ tile: tileInUse?.value ?? null, field: focusedField(), at: count });

/** Pressing beside the tile gone to is not leaving it; closing it is. An enlarged cell is compared as what is on screen. */
function inAnotherTile(mark: TypingMark): boolean {
  const grid = officeGrid()?.state.value;
  const tile = lastTile;
  if (!tile || !grid || tile.at <= mark.at || tile.uid === mark.tile) return false;
  return grid.expanded === null && grid.cells.some(({ uid }) => uid === tile.uid);
}

/** Whether the user has gone to type in something else since `mark`. A field they left counts while it holds what they wrote
 *  in it: one sent or emptied is done with. */
export const typesElsewhere = (mark: TypingMark): boolean =>
  inAnotherTile(mark) ||
  [...fields].some(
    ([field, { at, edited }]) =>
      at > mark.at && field !== mark.field && field.isConnected && (field === focusedField() || (edited && textIn(field).trim() !== "")),
  );

// What is looked for is asked again; only what was written is lost with its screen. The collection plugin's search is a plain
// text field, known by its test id.
const NOT_WRITTEN = 'input[type="search"], [role="searchbox"], [role="combobox"], [data-testid="collections-index-search"], [data-not-a-draft]';
/** A screen that stays in the page when it is closed, with what was written in it. */
const CLOSED_SCREEN = "[data-closed-screen]";

/** Whether something the user wrote is still in a text field on screen outside `inside`. */
export const textLeftOutside = (inside: Element | null): boolean =>
  [...fields].some(([field, { edited }]) => {
    if (!edited || !field.isConnected || field.matches(NOT_WRITTEN) || textIn(field).trim() === "") return false;
    return !(inside && containsThroughShadow(inside, field)) && closestThroughShadow(field, CLOSED_SCREEN) === null;
  });
