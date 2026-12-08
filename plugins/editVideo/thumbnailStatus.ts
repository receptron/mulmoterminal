import { isOutputJobStatus, type OutputJobStatus } from "./outputJobStatus.js";

// The thumbnail the card asks for: a frame of the edited video with a catch line Claude Code wrote from its transcript,
// made by mulmorecast as `<name>.edited.thumbnail.jpg`, its choice kept in `<name>.edited.thumbnail.json`. No face is
// looked for, so the optional face-detection packages are not needed.

/** Start making it (POST, `{ videoPath }`), or read the status (GET, `?videoPath=`). */
export const THUMBNAIL_ROUTE = "/api/plugin/editVideo/thumbnail";
/** Stop making it (POST, `{ videoPath }`). */
export const THUMBNAIL_CANCEL_ROUTE = "/api/plugin/editVideo/thumbnail/cancel";

export interface ThumbnailMade {
  thumbnailPath: string;
  catchLine: string;
}

export type ThumbnailStatus = OutputJobStatus<ThumbnailMade>;

export const isThumbnailStatus = (value: unknown): value is ThumbnailStatus =>
  isOutputJobStatus<ThumbnailMade>(value, (done) => typeof done.thumbnailPath === "string" && typeof done.catchLine === "string");
