import { isRecord } from "../../common/isRecord.js";
import { MAX_CLIPS, MAX_TIME_S, type Clip } from "./edit.js";
import { isTranscriptLines, type TranscriptLine } from "./transcript.js";

// The automatic edit the server runs for a card: transcribe, fill what the transcriber skipped, cut silences and filler
// words. A transcription takes minutes, longer than one request, so the card starts a job and asks for its status.

/** Start a job for a video (POST, `AutoEditStart`), or read its status (GET, `?videoPath=`). */
export const AUTO_EDIT_ROUTE = "/api/plugin/editVideo/autoEdit";
/** Download the transcription model for the automatic edit (POST); answers voice input's model status. */
export const AUTO_EDIT_MODEL_ROUTE = "/api/plugin/editVideo/model/download";
/** Write a corrected transcript line into the transcript (POST, `TranscriptLineFix`); answers the transcript's lines. */
export const TRANSCRIPT_LINE_ROUTE = "/api/plugin/editVideo/transcriptLine";

/** `full` transcribes first unless a transcript is already beside the video; `cut` only cuts, with the transcript if any. */
export const AUTO_EDIT_MODES = ["full", "cut"] as const;
export type AutoEditMode = (typeof AUTO_EDIT_MODES)[number];

export interface AutoEditStart {
  videoPath: string;
  mode: AutoEditMode;
  /** whisper's language code, or "auto" to let it detect the language. */
  language: string;
}

export interface TranscriptLineFix {
  /** The video the transcript is of: only the transcript mulmorecast keeps beside it can be written. */
  videoPath: string;
  transcriptPath: string;
  start: number;
  end: number;
  /** The line's text as the card listed it: two lines can share their times, a word DTW could not stretch. */
  was: string;
  text: string;
}

export interface AutoEditResult {
  clips: Clip[];
  sourceDuration_s: number;
  fillerCuts: number;
  transcriptPath?: string;
  transcript?: TranscriptLine[];
}

export const AUTO_EDIT_STEPS = ["transcribing", "cutting"] as const;
export type AutoEditStep = (typeof AUTO_EDIT_STEPS)[number];

export type AutoEditStatus =
  | { state: "none" }
  | { state: "queued" }
  | { state: "running"; step: AutoEditStep }
  /** The transcription model is not downloaded; the card offers the download and starts again. */
  | { state: "needsModel" }
  /** Commands the job needs and this machine does not have. */
  | { state: "unavailable"; missing: string[] }
  | { state: "failed"; error: string }
  | { state: "done"; result: AutoEditResult };

const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_TIME_S;

const isClip = (value: unknown): value is Clip =>
  isRecord(value) && isTime(value.start) && isTime(value.end) && typeof value.speed === "number" && Number.isFinite(value.speed);

/** Clips as the server sends them back: times in range, a speed, no more than an edit may hold. */
export const isClipList = (value: unknown): value is Clip[] => Array.isArray(value) && value.length <= MAX_CLIPS && value.every(isClip);

function isResult(value: unknown): value is AutoEditResult {
  if (!isRecord(value)) return false;
  const { clips, sourceDuration_s, fillerCuts, transcriptPath, transcript } = value;
  return (
    isClipList(clips) &&
    isTime(sourceDuration_s) &&
    typeof fillerCuts === "number" &&
    Number.isInteger(fillerCuts) &&
    fillerCuts >= 0 &&
    (transcriptPath === undefined || typeof transcriptPath === "string") &&
    (transcript === undefined || isTranscriptLines(transcript))
  );
}

/** A status as the server sends it; anything else is read as no status at all. */
export function isAutoEditStatus(value: unknown): value is AutoEditStatus {
  if (!isRecord(value)) return false;
  switch (value.state) {
    case "none":
    case "queued":
    case "needsModel":
      return true;
    case "running":
      return AUTO_EDIT_STEPS.some((step) => step === value.step);
    case "unavailable":
      return isStringList(value.missing);
    case "failed":
      return typeof value.error === "string";
    case "done":
      return isResult(value.result);
    default:
      return false;
  }
}

/** Whether the job is still to finish: the card keeps asking while it is. */
export const isPending = (status: AutoEditStatus): boolean => status.state === "queued" || status.state === "running";
