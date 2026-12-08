import { isRecord } from "../../common/isRecord.js";
import { isClipList } from "./autoEditStatus.js";
import type { Clip } from "./edit.js";

// A file the card has mulmorecast make from its last render, one button each: the publish text, the thumbnail. Each
// reads the edited video's transcript, which only a render whose captions finished leaves beside it.

/** Why making cannot start: a render of the video runs, or its last render here has no transcript to work from. */
export const OUTPUT_JOB_BLOCKS = ["rendering", "noTranscript"] as const;
export type OutputJobBlock = (typeof OUTPUT_JOB_BLOCKS)[number];

export type OutputJobStatus<Done extends object> =
  | { state: "idle" }
  | { state: "working"; clips: Clip[] }
  /** `clips` are the render's the file was made for: another edit on the card makes it an earlier edit's. */
  | ({ state: "done"; clips: Clip[] } & Done)
  | { state: "failed"; error: string }
  | { state: "cancelled" }
  | { state: "unavailable"; missing: string[] }
  | { state: "blocked"; reason: OutputJobBlock };

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");

const isBlock = (value: unknown): value is OutputJobBlock => OUTPUT_JOB_BLOCKS.some((block) => block === value);

/** A status of one of these jobs, given how to recognise what its finished state carries. */
export function isOutputJobStatus<Done extends object>(value: unknown, isDone: (done: Record<string, unknown>) => boolean): value is OutputJobStatus<Done> {
  if (!isRecord(value)) return false;
  switch (value.state) {
    case "idle":
    case "cancelled":
      return true;
    case "working":
      return isClipList(value.clips);
    case "done":
      return isDone(value) && isClipList(value.clips);
    case "failed":
      return typeof value.error === "string";
    case "unavailable":
      return isStrings(value.missing);
    case "blocked":
      return isBlock(value.reason);
    default:
      return false;
  }
}
