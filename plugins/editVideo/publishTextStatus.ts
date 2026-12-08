import { isOutputJobStatus, type OutputJobStatus } from "./outputJobStatus.js";

// The publish text the card asks for: title ideas, a description with chapters, and tags, written by mulmorecast with
// Claude Code from the edited video's transcript, as `<name>.edited.youtube.md`. It is mulmorecast's `publish` step,
// so a shorts list beside the video (`<name>.edited.shorts.json`) also gets its text, and a shorts text with no list is removed.

/** Start writing (POST, `{ videoPath }`), or read the status (GET, `?videoPath=`). */
export const PUBLISH_TEXT_ROUTE = "/api/plugin/editVideo/publishText";
/** Stop writing (POST, `{ videoPath }`). */
export const PUBLISH_TEXT_CANCEL_ROUTE = "/api/plugin/editVideo/publishText/cancel";

export interface PublishTextWritten {
  textPath: string;
  text: string;
}

export type PublishTextStatus = OutputJobStatus<PublishTextWritten>;

export const isPublishTextStatus = (value: unknown): value is PublishTextStatus =>
  isOutputJobStatus<PublishTextWritten>(value, (done) => typeof done.textPath === "string" && typeof done.text === "string");
