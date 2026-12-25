// Where the user has gone to type, for telling whether they are still where they asked for something (onScreen.ts).
//
// Only what follows from something they do counts: a terminal also takes the keyboard by itself, when a remote host answers
// late for example.
import type { Ref } from "vue";
import { router } from "../router";
import { officeGrid } from "./officeChats";
import { isGridScreen } from "./officeMode";
import { activeField, closestAcrossRoots, originOf } from "./shadowFields";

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
/** Where a terminal was last gone to by hand: a tile, or the terminal in the pane beside a collection. */
let lastUsed: { place: number | Element; at: number } | null = null;
/** The text fields outside the tiles. All of them: a reply left in one is lost with the screen, whatever is gone to next. */
const fields = new Map<Element, { at: number; edited: boolean }>();

const TERMINAL_INPUT = ".xterm-helper-textarea";
const TERMINAL = `.xterm, ${TERMINAL_INPUT}`;
const TYPED_INPUTS = ["text", "search", "url", "email", "tel", "password", "number"].map((type) => `input[type="${type}"]`);
const TEXT_FIELD = ["input:not([type])", ...TYPED_INPUTS, "textarea", '[contenteditable]:not([contenteditable="false"])'].join();

// Another screen shows a cell only in a collection's pane, which is not a tile.
const tileOf = (field: Element): number | null => {
  if (!isGridScreen(router.currentRoute.value.name)) return null;
  const uid = closestAcrossRoots(field, "[data-uid]")?.getAttribute("data-uid");
  return uid ? Number(uid) : null;
};

function noteField(target: EventTarget | null, edits: boolean): void {
  if (!(target instanceof Element) || !target.matches(TEXT_FIELD)) return;
  count += 1;
  const uid = tileOf(target);
  if (uid !== null) lastTile = { uid, at: count };
  if (uid !== null || target.matches(TERMINAL_INPUT)) return;
  [...fields.keys()].filter((field) => !field.isConnected).forEach((field) => fields.delete(field));
  fields.set(target, { at: count, edited: edits || fields.get(target)?.edited === true });
}

function noteUse(target: EventTarget | null): void {
  if (!(target instanceof Element)) return;
  const terminal = closestAcrossRoots(target, TERMINAL);
  if (!terminal && !target.matches(TEXT_FIELD)) return;
  const place = tileOf(target) ?? terminal;
  if (place === null) return;
  count += 1;
  lastUsed = { place, at: count };
}

// Until the browser is done with what the user did: the keyboard moves after the event itself, or once Vue has rendered.
let acting = 0;
let byTab = false;
function noteAct(event: Event): void {
  acting += 1;
  byTab = event instanceof KeyboardEvent && event.key === "Tab";
  setTimeout(() => (acting -= 1));
}
const onWindow = (type: string, heard: (event: Event) => void) => window.addEventListener(type, heard, { capture: true, passive: true });
["pointerdown", "mousedown", "keydown", "click"].forEach((type) => onWindow(type, noteAct));
onWindow("focusin", (event) => {
  if (acting === 0) return;
  noteField(originOf(event), false);
  // A press or a key typed says itself where it is. Tab does by where it takes the keyboard.
  if (byTab) noteUse(originOf(event));
});
["pointerdown", "click", "keydown", "input"].forEach((type) => onWindow(type, (event) => noteUse(originOf(event))));
onWindow("keydown", (event) => noteField(originOf(event), false));
onWindow("input", (event) => noteField(originOf(event), true));

const textIn = (field: Element): string =>
  field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value : (field.textContent ?? "");

export const typingMark = (): TypingMark => ({ tile: tileInUse?.value ?? null, field: activeField(), at: count });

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
      at > mark.at && field !== mark.field && field.isConnected && (field === activeField() || (edited && textIn(field).trim() !== "")),
  );

export const usesSoFar = (): number => count;

/** Whether the user has pressed or typed in a terminal since `usesSoFar` was read, whichever had the keyboard then. Not part of
 *  `typesElsewhere`: a chat's button can be in the tile typed in, and a chat asked for beside a collection comes into that pane. */
export function usesTerminalSince(at: number): boolean {
  if (!lastUsed || lastUsed.at <= at) return false;
  const { place } = lastUsed;
  if (typeof place !== "number") return place.isConnected;
  return officeGrid()?.state.value.cells.some(({ uid }) => uid === place) === true;
}
