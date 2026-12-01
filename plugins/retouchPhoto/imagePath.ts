import { rawContentType } from "../../common/rawContentType.js";

// SVG and icons are images to a browser but not photos a pixel transform means anything on.
const RETOUCHABLE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif", "image/bmp"]);

// The longest path macOS and Linux open (PATH_MAX); a longer one names no file, and keeps hand-backs bounded.
export const MAX_PATH_LENGTH = 4096;

export const isAbsoluteOrHome = (filePath: string): boolean => /^(\/|~\/|[A-Za-z]:[\\/])/.test(filePath);

export type PathCheck = { ok: true; imagePath: string } | { ok: false; message: string };

/** A photo path the card can load through the one-file grant: absolute (or ~/) and of a photo type. */
export function checkImagePath(raw: unknown, field = "imagePath"): PathCheck {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, message: `\`${field}\` is required.` };
  const imagePath = raw.trim();
  if (imagePath.length > MAX_PATH_LENGTH) return { ok: false, message: `\`${field}\` is longer than ${MAX_PATH_LENGTH} characters.` };
  if (!isAbsoluteOrHome(imagePath)) return { ok: false, message: `\`${field}\` must be absolute (or start with ~/): ${imagePath}` };
  if (!RETOUCHABLE_TYPES.has(rawContentType(imagePath))) {
    return { ok: false, message: `Not a photo format the Canvas can draw (JPEG, PNG, WebP, AVIF, GIF, BMP): ${imagePath}` };
  }
  return { ok: true, imagePath };
}
