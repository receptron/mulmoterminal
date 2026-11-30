import type { ToolResult } from "gui-chat-protocol";
import { isRecord } from "../../common/isRecord.js";
import { rawContentType } from "../../common/rawContentType.js";
import { normalizeAdjustments, type Adjustments } from "./adjustments.js";
import { isFullFrame, type CropRect } from "./crop.js";
import { normalizeGeometry, type Geometry } from "./geometry.js";
import { normalizeFilter, type Filter } from "./filters.js";
import { normalizeMasks, type Mask } from "./masks.js";
import type { RetouchData } from "./retouchData.js";

// SVG and icons are images to a browser but not photos a pixel transform means anything on.
const RETOUCHABLE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif", "image/bmp"]);

const isAbsoluteOrHome = (filePath: string): boolean => /^(\/|~\/|[A-Za-z]:[\\/])/.test(filePath);

type PathCheck = { ok: true; imagePath: string } | { ok: false; message: string };

function checkImagePath(raw: unknown): PathCheck {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, message: "`imagePath` is required." };
  const imagePath = raw.trim();
  if (!isAbsoluteOrHome(imagePath)) return { ok: false, message: `\`imagePath\` must be absolute (or start with ~/): ${imagePath}` };
  if (!RETOUCHABLE_TYPES.has(rawContentType(imagePath))) {
    return { ok: false, message: `Not a photo format the Canvas can retouch (JPEG, PNG, WebP, AVIF, GIF, BMP): ${imagePath}` };
  }
  return { ok: true, imagePath };
}

const PERCENT = 100;
const percent = (fraction: number): string => `${Math.round(fraction * PERCENT)}%`;
const describeCrop = (crop: CropRect): string => `${percent(crop.width)} x ${percent(crop.height)} from ${percent(crop.x)}, ${percent(crop.y)}`;

const describeGeometry = (geometry: Geometry): string[] => [
  ...(geometry.rotate === 0 ? [] : [`rotate ${geometry.rotate} degrees clockwise`]),
  ...(geometry.perspectiveVertical === 0 ? [] : [`vertical perspective ${geometry.perspectiveVertical}`]),
  ...(geometry.perspectiveHorizontal === 0 ? [] : [`horizontal perspective ${geometry.perspectiveHorizontal}`]),
  ...(geometry.straighten === 0 ? [] : [`straighten ${geometry.straighten} degrees`]),
  ...(geometry.flipHorizontal ? ["flipped horizontally"] : []),
  ...(geometry.flipVertical ? ["flipped vertically"] : []),
  ...(isFullFrame(geometry.crop) ? [] : [`crop ${describeCrop(geometry.crop)}`]),
];

const describeChanges = (adjustments: Adjustments, geometry: Geometry, filter: Filter | null, masks: readonly Mask[]): string =>
  [
    ...(filter ? [`filter ${filter.name} at ${filter.intensity}%`] : []),
    ...Object.entries(adjustments)
      .filter(([, value]) => value !== 0)
      .map(([name, value]) => `${name} ${value}`),
    ...describeGeometry(geometry),
    ...(masks.length > 0 ? [`masks ${masks.map((mask) => mask.name).join(" / ")}`] : []),
  ].join(", ") || "no changes";

/** A failure is narrate-only (no `data`), so no card is drawn for a call that cannot show a photo. */
export function buildRetouchResult(args: unknown): ToolResult<RetouchData, RetouchData> {
  const source = isRecord(args) ? args : {};
  const pathCheck = checkImagePath(source.imagePath);
  if (!pathCheck.ok) return { message: pathCheck.message };
  const note = typeof source.note === "string" && source.note.trim() !== "" ? source.note.trim() : undefined;
  const adjustments = normalizeAdjustments(source.adjustments);
  const geometry = normalizeGeometry(source.geometry);
  const filter = normalizeFilter(source.filter);
  const masks = normalizeMasks(source.masks);
  const data: RetouchData = {
    imagePath: pathCheck.imagePath,
    adjustments,
    geometry,
    ...(filter ? { filter } : {}),
    ...(masks.length > 0 ? { masks } : {}),
    ...(note === undefined ? {} : { note }),
  };
  return {
    title: "Retouch photo",
    message: `Showing ${pathCheck.imagePath} with ${describeChanges(adjustments, geometry, filter, masks)}.`,
    instructions:
      "The photo is on the user's Canvas with these values applied (out-of-range values were clamped; jsonData has what is shown). " +
      "The user may adjust the sliders and send the values back as their next message.",
    data,
    jsonData: data,
  };
}
