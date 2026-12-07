import { isRecord } from "../../common/isRecord.js";
import { MAX_TEXT_LENGTH, MAX_TEXTS, MAX_TIME_S, TEXT_POSITIONS, type Clip, type TimedText } from "./edit.js";
import { isClipList } from "./autoEditStatus.js";

// The render the card starts on the server: its status as the card polls it. The render itself is mulmorecast's.

/** Start a render (POST, `RenderStart`), or read its status (GET, `?videoPath=`). */
export const RENDER_ROUTE = "/api/plugin/editVideo/render";
/** Stop the render of a video (POST, `{ videoPath }`). */
export const RENDER_CANCEL_ROUTE = "/api/plugin/editVideo/render/cancel";

export interface RenderStart {
  videoPath: string;
  clips: Clip[];
  /** Burned in over the rendered video. */
  texts: TimedText[];
}

/** What runs while rendering: the edited video, then the captions made for it. */
export const RENDER_STEPS = ["video", "captions"] as const;
export type RenderStep = (typeof RENDER_STEPS)[number];

/** What became of the captions of a render whose video was written. */
export type CaptionsOutcome =
  | { state: "done"; videoPath: string; srtPath: string }
  | { state: "noTranscript" }
  | { state: "retimed" }
  | { state: "unavailable"; missing: string[] }
  | { state: "failed"; error: string }
  | { state: "cancelled" };

export type RenderStatus =
  | { state: "idle" }
  | { state: "rendering"; clips: Clip[]; texts: TimedText[]; step: RenderStep }
  | { state: "done"; outputPath: string; clips: Clip[]; texts: TimedText[]; captions: CaptionsOutcome }
  | { state: "failed"; error: string }
  | { state: "cancelled" }
  | { state: "unavailable"; missing: string[] };

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");

const isStep = (value: unknown): value is RenderStep => RENDER_STEPS.some((step) => step === value);

export function isCaptionsOutcome(value: unknown): value is CaptionsOutcome {
  if (!isRecord(value)) return false;
  switch (value.state) {
    case "noTranscript":
    case "retimed":
    case "cancelled":
      return true;
    case "done":
      return typeof value.videoPath === "string" && typeof value.srtPath === "string";
    case "unavailable":
      return isStrings(value.missing);
    case "failed":
      return typeof value.error === "string";
    default:
      return false;
  }
}

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_TIME_S;

const isTimedText = (value: unknown): value is TimedText =>
  isRecord(value) &&
  typeof value.text === "string" &&
  value.text.length <= MAX_TEXT_LENGTH &&
  isTime(value.start) &&
  isTime(value.end) &&
  TEXT_POSITIONS.some((position) => position === value.position);

/** The texts a render was started with, as the server sends them back. */
export const isTextList = (value: unknown): value is TimedText[] => Array.isArray(value) && value.length <= MAX_TEXTS && value.every(isTimedText);

export function isRenderStatus(value: unknown): value is RenderStatus {
  if (!isRecord(value)) return false;
  switch (value.state) {
    case "idle":
    case "cancelled":
      return true;
    case "rendering":
      return isClipList(value.clips) && isTextList(value.texts) && isStep(value.step);
    case "done":
      return typeof value.outputPath === "string" && isClipList(value.clips) && isTextList(value.texts) && isCaptionsOutcome(value.captions);
    case "failed":
      return typeof value.error === "string";
    case "unavailable":
      return isStrings(value.missing);
    default:
      return false;
  }
}

export const isRendering = (status: RenderStatus | null): boolean => status?.state === "rendering";
