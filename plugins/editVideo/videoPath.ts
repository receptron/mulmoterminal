import { rawContentType } from "../../common/rawContentType.js";
import { isAbsoluteOrHome, MAX_PATH_LENGTH } from "../retouchPhoto/imagePath.js";

// The video types a browser's <video> plays and the raw route serves as video.
const PLAYABLE_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export type VideoPathCheck = { ok: true; videoPath: string } | { ok: false; message: string };

/** A video path the card can load through the one-file grant: absolute (or ~/) and of a video type. */
export function checkVideoPath(raw: unknown): VideoPathCheck {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, message: "`videoPath` is required." };
  const videoPath = raw.trim();
  if (videoPath.length > MAX_PATH_LENGTH) return { ok: false, message: `\`videoPath\` is longer than ${MAX_PATH_LENGTH} characters.` };
  if (!isAbsoluteOrHome(videoPath)) return { ok: false, message: `\`videoPath\` must be absolute (or start with ~/): ${videoPath}` };
  if (!PLAYABLE_TYPES.has(rawContentType(videoPath))) return { ok: false, message: `Not a video the Canvas can play (MP4, WebM, MOV): ${videoPath}` };
  return { ok: true, videoPath };
}
