import { isRecord } from "../../common/isRecord.js";
import { isClipList } from "./autoEditStatus.js";
import type { Clip } from "./edit.js";

// The publish text the card asks for: title ideas, a description with chapters, and tags, written by mulmorecast with
// Claude Code from the edited video's transcript, as `<name>.edited.youtube.md`. It is mulmorecast's `publish` step,
// so a shorts list beside the video (`<name>.edited.shorts.json`) also gets its text, and a shorts text with no list is removed.

/** Start writing (POST, `{ videoPath }`), or read the status (GET, `?videoPath=`). */
export const PUBLISH_TEXT_ROUTE = "/api/plugin/editVideo/publishText";
/** Stop writing (POST, `{ videoPath }`). */
export const PUBLISH_TEXT_CANCEL_ROUTE = "/api/plugin/editVideo/publishText/cancel";

/** Why writing cannot start: a render of the video runs, or its last render here has no transcript to write from. */
export const PUBLISH_TEXT_BLOCKS = ["rendering", "noTranscript"] as const;
export type PublishTextBlock = (typeof PUBLISH_TEXT_BLOCKS)[number];

export type PublishTextStatus =
  | { state: "idle" }
  | { state: "writing"; clips: Clip[] }
  /** `clips` are the render's the text was written for: another edit on the card makes it an earlier edit's. */
  | { state: "done"; textPath: string; text: string; clips: Clip[] }
  | { state: "failed"; error: string }
  | { state: "cancelled" }
  | { state: "unavailable"; missing: string[] }
  | { state: "blocked"; reason: PublishTextBlock };

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((each) => typeof each === "string");

const isBlock = (value: unknown): value is PublishTextBlock => PUBLISH_TEXT_BLOCKS.some((block) => block === value);

export function isPublishTextStatus(value: unknown): value is PublishTextStatus {
  if (!isRecord(value)) return false;
  switch (value.state) {
    case "idle":
    case "cancelled":
      return true;
    case "writing":
      return isClipList(value.clips);
    case "done":
      return typeof value.textPath === "string" && typeof value.text === "string" && isClipList(value.clips);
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
