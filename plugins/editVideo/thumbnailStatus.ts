import { isRecord } from "../../common/isRecord.js";
import { isOutputJobStatus, type OutputJobStatus } from "./outputJobStatus.js";

// The thumbnail the card asks for: a frame of the edited video with a catch line Claude Code wrote from its transcript,
// made by mulmorecast as `<name>.edited.thumbnail.jpg`, its choice kept in `<name>.edited.thumbnail.json`. No face is
// looked for, so the optional face-detection packages are not needed.

/** Start making it (POST, `{ videoPath }` and a `ThumbnailAsked`), or read the status (GET, `?videoPath=`). */
export const THUMBNAIL_ROUTE = "/api/plugin/editVideo/thumbnail";
/** Stop making it (POST, `{ videoPath }`). */
export const THUMBNAIL_CANCEL_ROUTE = "/api/plugin/editVideo/thumbnail/cancel";

export interface ThumbnailMade {
  thumbnailPath: string;
  catchLine: string;
  /** What mulmorecast chose the line from; a fixed line naming another is refused, as it would replace a newer one. */
  madeFrom: string;
  /** The longest line mulmorecast takes. */
  maxChars: number;
}

/** The catch line as the card fixed it, sent with the `madeFrom` it was shown with. */
export interface CatchLineFix {
  madeFrom: string;
  catchLine: string;
}

/**
 * What a start asks beyond the video. Nothing: the line saved beside the video is used again if a person fixed it,
 * else Claude Code writes one. `catchLine`: save this fix first and draw it. `regenerate`: Claude Code writes a new
 * line, and mulmorecast keeps a fixed one aside. A start asks for one of the two at most.
 */
export type ThumbnailAsked = { catchLine: CatchLineFix } | { regenerate: true } | Record<string, never>;

export type ThumbnailStatus = OutputJobStatus<ThumbnailMade>;

export const isThumbnailStatus = (value: unknown): value is ThumbnailStatus =>
  isOutputJobStatus<ThumbnailMade>(
    value,
    (done) =>
      typeof done.thumbnailPath === "string" && typeof done.catchLine === "string" && typeof done.madeFrom === "string" && typeof done.maxChars === "number",
  );

const isCatchLineFix = (value: unknown): value is CatchLineFix => isRecord(value) && typeof value.madeFrom === "string" && typeof value.catchLine === "string";

/** What a start's body asks, from its `catchLine` and `regenerate`; null for anything else, or for both at once. */
export function thumbnailAskedOf(body: Record<string, unknown>): ThumbnailAsked | null {
  const { catchLine, regenerate } = body;
  if (catchLine !== undefined && regenerate !== undefined) return null;
  if (catchLine !== undefined) return isCatchLineFix(catchLine) ? { catchLine: { madeFrom: catchLine.madeFrom, catchLine: catchLine.catchLine } } : null;
  if (regenerate !== undefined) return regenerate === true ? { regenerate: true } : null;
  return {};
}
