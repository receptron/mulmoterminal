import { isRecord } from "../../common/isRecord.js";
import { isRenderStatus, type RenderStatus } from "./renderStatus.js";

// The words of a render's captions as the card fixes them: mulmorecast's captions, telops and topic labels beside the
// edited video, saved through mulmorecast so its next run (or a CLI run) burns them without the text model.

/** Read the words to fix (GET, `?videoPath=` the source), or save a fix and burn again (POST, `CaptionsFixRequest`). */
export const CAPTIONS_FIX_ROUTE = "/api/plugin/editVideo/captions";

export interface TimedWords {
  start_s: number;
  text: string;
}

export interface CaptionLine extends TimedWords {
  end_s: number;
}

export interface CaptionsToFix {
  /** What mulmorecast made these words from; a save naming another is refused as stale. */
  madeFrom: string;
  cues: CaptionLine[];
  telops: TimedWords[];
  topics: TimedWords[];
}

export type CaptionsToFixAnswer = { state: "none" } | { state: "ready"; captions: CaptionsToFix };

/** The words, one per caption, telop and topic label, in the order they were read. */
export interface CaptionsFix {
  madeFrom: string;
  cues: string[];
  telops: string[];
  topics: string[];
}

export interface CaptionsFixRequest extends CaptionsFix {
  videoPath: string;
}

/**
 * Why a fix was not saved: the words were made again since they were read (`stale`), a render runs (`rendering`), the
 * file is gone (`missing`), the fix does not fit it (`malformed`), the video's last render has no captions here
 * (`notCaptioned`), or something else went wrong (`failed`).
 */
export const FIX_REFUSALS = ["stale", "rendering", "missing", "malformed", "notCaptioned", "failed"] as const;
export type FixRefusal = (typeof FIX_REFUSALS)[number];

export type CaptionsFixAnswer = { state: "saved"; status: RenderStatus } | { state: "refused"; reason: FixRefusal; error: string };

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");

const isTimedWords = (value: unknown): value is TimedWords => isRecord(value) && typeof value.start_s === "number" && typeof value.text === "string";

const isCaptionLine = (value: unknown): value is CaptionLine => isTimedWords(value) && isRecord(value) && typeof value.end_s === "number";

const isListOf =
  <T>(isOne: (value: unknown) => value is T) =>
  (value: unknown): value is T[] =>
    Array.isArray(value) && value.every(isOne);

export function isCaptionsToFix(value: unknown): value is CaptionsToFix {
  return (
    isRecord(value) &&
    typeof value.madeFrom === "string" &&
    isListOf(isCaptionLine)(value.cues) &&
    isListOf(isTimedWords)(value.telops) &&
    isListOf(isTimedWords)(value.topics)
  );
}

export function isCaptionsToFixAnswer(value: unknown): value is CaptionsToFixAnswer {
  if (!isRecord(value)) return false;
  if (value.state === "none") return true;
  return value.state === "ready" && isCaptionsToFix(value.captions);
}

export function isCaptionsFix(value: unknown): value is CaptionsFix {
  return isRecord(value) && typeof value.madeFrom === "string" && isStrings(value.cues) && isStrings(value.telops) && isStrings(value.topics);
}

const isFixRefusal = (value: unknown): value is FixRefusal => FIX_REFUSALS.some((reason) => reason === value);

export function isCaptionsFixAnswer(value: unknown): value is CaptionsFixAnswer {
  if (!isRecord(value)) return false;
  if (value.state === "saved") return isRenderStatus(value.status);
  return value.state === "refused" && isFixRefusal(value.reason) && typeof value.error === "string";
}

/** Whether any field differs from the words as read. */
export const isChanged = (captions: CaptionsToFix, fix: CaptionsFix): boolean =>
  captions.cues.some((cue, index) => cue.text !== fix.cues[index]) ||
  captions.telops.some((telop, index) => telop.text !== fix.telops[index]) ||
  captions.topics.some((topic, index) => topic.text !== fix.topics[index]);
