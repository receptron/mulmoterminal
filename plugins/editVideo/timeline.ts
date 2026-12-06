import type { Clip, TimedText } from "./edit.js";
import { clamp } from "../editorKit/numbers.js";

// The edited timeline: the clips played one after another, each lasting its length in the source divided
// by its speed. "Output time" is a time on that timeline; "source time" is a time in the video file.

/** Where the player is: which clip, and the time in the source within it. */
export interface PlayPosition {
  index: number;
  sourceTime: number;
}

/** What the player does when it next looks at the source: carry on, jump to the next clip, or stop. */
export type PlayStep = { kind: "play" } | { kind: "seek"; index: number; sourceTime: number; speed: number } | { kind: "end" };

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const TENTHS_PER_SECOND = 10;
const TWO_DIGITS = 2;
/** "05.3": two digits, the point and the tenths. */
const SECONDS_TEXT_WIDTH = 4;

export const clipLength = (clip: Clip): number => (clip.end - clip.start) / clip.speed;

export const editLength = (clips: readonly Clip[]): number => clips.reduce((sum, clip) => sum + clipLength(clip), 0);

/** Where each clip starts on the edited timeline. */
export function clipOffsets(clips: readonly Clip[]): number[] {
  const offsets: number[] = [];
  clips.reduce((at, clip) => {
    offsets.push(at);
    return at + clipLength(clip);
  }, 0);
  return offsets;
}

/** The clip playing at an output time, and the source time in it. A time between two clips is the later
 *  clip's start; the edit's end is the last clip's end. */
export function locate(clips: readonly Clip[], outputTime: number): PlayPosition {
  const offsets = clipOffsets(clips);
  const time = clamp(outputTime, 0, editLength(clips));
  const index = offsets.reduce((found, offset, at) => (offset <= time ? at : found), 0);
  const clip = clips[index];
  if (!clip) return { index: 0, sourceTime: 0 };
  return { index, sourceTime: clamp(clip.start + (time - (offsets[index] ?? 0)) * clip.speed, clip.start, clip.end) };
}

/** The output time of a source time in a given clip; a source time outside the clip is held at its edge. */
export function outputTimeAt(clips: readonly Clip[], position: PlayPosition): number {
  const clip = clips[position.index];
  if (!clip) return 0;
  const offset = clipOffsets(clips)[position.index] ?? 0;
  return offset + (clamp(position.sourceTime, clip.start, clip.end) - clip.start) / clip.speed;
}

/** The output time where the edit first plays any of a source span (a line of the transcript), or null when every clip cuts it. */
export function outputTimeOfSpan(clips: readonly Clip[], start: number, end: number): number | null {
  const index = clips.findIndex((clip) => clip.start < end && start < clip.end);
  const clip = clips[index];
  return clip ? outputTimeAt(clips, { index, sourceTime: Math.max(start, clip.start) }) : null;
}

/** The text on screen at an output time: from its start up to, not including, its end. */
export const textsAt = (texts: readonly TimedText[], outputTime: number): TimedText[] =>
  texts.filter((text) => text.start <= outputTime && outputTime < text.end);

/** Text that starts at or after the edit's end is never on screen: a clip trimmed or deleted under it left it there. */
export const startsAfterEnd = (text: TimedText, length: number): boolean => text.start >= length;

/** The player's next move once the source is at `sourceTime` in clip `index`: past the clip's end, the next clip or the end. */
export function nextStep(clips: readonly Clip[], index: number, sourceTime: number): PlayStep {
  const clip = clips[index];
  if (!clip) return { kind: "end" };
  if (sourceTime < clip.end) return { kind: "play" };
  return afterClip(clips, index);
}

/** What follows clip `index` once it has finished, however it finished (its end passed, or the source ran out). */
export function afterClip(clips: readonly Clip[], index: number): PlayStep {
  const next = clips[index + 1];
  return next ? { kind: "seek", index: index + 1, sourceTime: next.start, speed: next.speed } : { kind: "end" };
}

/** A time as the card shows it: m:ss.s, or h:mm:ss.s from an hour. */
export function formatTime(seconds: number): string {
  const tenths = Math.round(Math.max(0, seconds) * TENTHS_PER_SECOND);
  const wholeSeconds = Math.floor(tenths / TENTHS_PER_SECOND);
  const hours = Math.floor(wholeSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor(wholeSeconds / SECONDS_PER_MINUTE) % SECONDS_PER_MINUTE;
  const secondsPart = (wholeSeconds % SECONDS_PER_MINUTE) + (tenths % TENTHS_PER_SECOND) / TENTHS_PER_SECOND;
  const secondsText = secondsPart.toFixed(1).padStart(SECONDS_TEXT_WIDTH, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(TWO_DIGITS, "0")}:${secondsText}` : `${minutes}:${secondsText}`;
}
