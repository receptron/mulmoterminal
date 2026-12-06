import type { FrameRange, FrameRate } from "mulmorecast";
import { DEFAULT_SPEED, MAX_TIME_S, type Clip } from "./edit.js";

const MS_PER_S = 1000;

/** A frame's start in seconds, to the millisecond: finer than any frame, and short in the JSON the card stores. */
const frameStart_s = (frame: number, frameRate: FrameRate): number =>
  Math.min(MAX_TIME_S, Math.round((frame * frameRate.denominator * MS_PER_S) / frameRate.numerator) / MS_PER_S);

/** The kept frame ranges of a plan as clips at normal speed: a range runs to the end of its last frame. */
export const autoCutClips = (frameRanges: readonly FrameRange[], frameRate: FrameRate): Clip[] =>
  frameRanges
    .map((range) => ({ start: frameStart_s(range.first, frameRate), end: frameStart_s(range.last + 1, frameRate), speed: DEFAULT_SPEED }))
    .filter((clip) => clip.end > clip.start);
