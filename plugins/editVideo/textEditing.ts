import { snapTime } from "./clipEditing.js";
import { cutWords, DEFAULT_POSITION, MAX_TEXTS, MAX_TIME_S, TEXT_POSITIONS, type TextPosition, type TimedText, type VideoEdit } from "./edit.js";
import { editLength } from "./timeline.js";

// The card's edits to the text over a video edit. Each returns a new edit that `isVideoEdit` accepts, with the clips
// as they were; a change that cannot apply returns the same edit object, so the card can tell nothing happened.

/** How long a text added at the play head lasts. */
export const DEFAULT_TEXT_LENGTH_S = 3;
/** The shortest a text can be made by dragging its edges together: long enough to be seen at all. */
export const MIN_TEXT_LENGTH_S = 0.1;

interface Span {
  start: number;
  end: number;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Where text can be: the edit's length, and never past the reader's bound on any time. */
export const textTimeLimit = (edit: VideoEdit): number => Math.min(editLength(edit.clips), MAX_TIME_S);

/** The shortest a text can be in this edit: the minimum, or the whole edit when the edit is shorter. */
const minimumLength = (limit: number): number => Math.min(MIN_TEXT_LENGTH_S, limit);

/** Words as the reader stores them, or null for none. */
function cleanWords(raw: string): string | null {
  const words = cutWords(raw.trim());
  return words === "" ? null : words;
}

/** The edit with one text replaced by what `change` makes of it, or the same edit when there is no such text or
 *  `change` refuses (null). */
function withText(edit: VideoEdit, index: number, change: (text: TimedText, limit: number) => TimedText | null): VideoEdit {
  const text = edit.texts[index];
  if (!text) return edit;
  const changed = change(text, textTimeLimit(edit));
  if (!changed) return edit;
  return { ...edit, texts: edit.texts.map((each, at) => (at === index ? changed : each)) };
}

/** A span of `length` starting as near `start` as fits in the edit: pulled earlier when it would run past the end. */
function placeSpan(start: number, length: number, limit: number): Span {
  const span = clamp(length, minimumLength(limit), limit);
  const placed = clamp(snapTime(start), 0, limit - span);
  return { start: placed, end: Math.min(limit, placed + span) };
}

/** A span starting at `start`, as the add button says, held only so the minimum length fits; the default length,
 *  cut short at the end. Unlike placeSpan the start is never pulled back to keep the length. */
function spanFrom(start: number, limit: number): Span {
  const placed = clamp(snapTime(start), 0, limit - minimumLength(limit));
  return { start: placed, end: Math.min(limit, placed + DEFAULT_TEXT_LENGTH_S) };
}

/** Whether a list of `count` texts over an edit `length` seconds long takes one more: below the reader's count, and an
 *  edit with time to put it in. */
export const roomForText = (count: number, length: number): boolean => count < MAX_TEXTS && length > 0;

export const canAddText = (edit: VideoEdit): boolean => roomForText(edit.texts.length, textTimeLimit(edit));

/** A text starting at an output time, of the default length or up to the end, at the bottom, appended so the other rows keep their places.
 *  Its index, or null when nothing was added (a full list, empty words, a time that is not a number). */
export function addText(edit: VideoEdit, time: number, words: string): { edit: VideoEdit; index: number | null } {
  const text = cleanWords(words);
  if (text === null || !Number.isFinite(time) || !canAddText(edit)) return { edit, index: null };
  const added: TimedText = { text, ...spanFrom(time, textTimeLimit(edit)), position: DEFAULT_POSITION };
  return { edit: { ...edit, texts: [...edit.texts, added] }, index: edit.texts.length };
}

/** The text's words, trimmed and cut to the reader's length; empty words are refused (delete the text instead). */
export function setTextWords(edit: VideoEdit, index: number, words: string): VideoEdit {
  const text = cleanWords(words);
  return text === null ? edit : withText(edit, index, (current) => ({ ...current, text }));
}

/** The text's start, held inside the edit and at least the minimum length before its end, which stays. */
export function setTextStart(edit: VideoEdit, index: number, start: number): VideoEdit {
  if (!Number.isFinite(start)) return edit;
  return withText(edit, index, (current, limit) => {
    const end = clamp(current.end, minimumLength(limit), limit);
    return { ...current, start: clamp(snapTime(start), 0, end - minimumLength(limit)), end };
  });
}

/** The text's end, held inside the edit and at least the minimum length after its start, which stays. */
export function setTextEnd(edit: VideoEdit, index: number, end: number): VideoEdit {
  if (!Number.isFinite(end)) return edit;
  return withText(edit, index, (current, limit) => {
    const start = clamp(current.start, 0, limit - minimumLength(limit));
    return { ...current, start, end: clamp(snapTime(end), start + minimumLength(limit), limit) };
  });
}

/** The whole text moved to start at `start`, keeping its length, held inside the edit. */
export function moveText(edit: VideoEdit, index: number, start: number): VideoEdit {
  if (!Number.isFinite(start)) return edit;
  return withText(edit, index, (current, limit) => ({ ...current, ...placeSpan(start, current.end - current.start, limit) }));
}

/** Where the text sits over the picture; anything but a known position is refused. */
export function setTextPosition(edit: VideoEdit, index: number, position: TextPosition): VideoEdit {
  if (!TEXT_POSITIONS.some((known) => known === position)) return edit;
  return withText(edit, index, (current) => ({ ...current, position }));
}

/** The selected row once row `removed` is gone: none when it was the one removed, one up when it was below it. */
export function selectionAfterRemove(selected: number | null, removed: number): number | null {
  if (selected === null || selected === removed) return null;
  return selected > removed ? selected - 1 : selected;
}

export function removeText(edit: VideoEdit, index: number): VideoEdit {
  if (!edit.texts[index]) return edit;
  return { ...edit, texts: edit.texts.filter((_text, at) => at !== index) };
}
