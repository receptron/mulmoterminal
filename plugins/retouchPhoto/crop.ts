import { isRecord } from "../../common/isRecord";

/** A crop, as fractions of the frame it cuts from: the photo after rotating, straightening and flipping. */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const FULL_FRAME: CropRect = { x: 0, y: 0, width: 1, height: 1 };

// The smallest side a crop may have, so a drag can never collapse it to nothing.
export const MIN_CROP_FRACTION = 0.05;

// Lets a rect computed in floating point (1/3 + 2/3) still count as inside the frame.
const EDGE_TOLERANCE = 1e-9;

export const CROP_ASPECTS = [
  { name: "free", ratio: null },
  { name: "original", ratio: "original" },
  { name: "square", ratio: 1 },
  { name: "4:5", ratio: 4 / 5 },
  { name: "3:2", ratio: 3 / 2 },
  { name: "16:9", ratio: 16 / 9 },
  { name: "9:16", ratio: 9 / 16 },
] as const;

export type CropAspectName = (typeof CROP_ASPECTS)[number]["name"];

export type CropHandle = "move" | "nw" | "ne" | "sw" | "se";

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const isUsableNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Any input to a rect inside the frame, at least the minimum size; anything unusable is the whole frame. */
export function normalizeCrop(raw: unknown): CropRect {
  if (!isRecord(raw) || ![raw.x, raw.y, raw.width, raw.height].every(isUsableNumber)) return { ...FULL_FRAME };
  const width = clamp(Number(raw.width), MIN_CROP_FRACTION, 1);
  const height = clamp(Number(raw.height), MIN_CROP_FRACTION, 1);
  return { x: clamp(Number(raw.x), 0, 1 - width), y: clamp(Number(raw.y), 0, 1 - height), width, height };
}

const inUnit = (value: unknown): value is number => isUsableNumber(value) && value >= -EDGE_TOLERANCE && value <= 1 + EDGE_TOLERANCE;

/** A rect inside the frame and at least the minimum size — what `normalizeCrop` produces. */
export const isCropShape = (value: unknown): value is CropRect =>
  isRecord(value) &&
  [value.x, value.y, value.width, value.height].every(inUnit) &&
  Number(value.width) >= MIN_CROP_FRACTION - EDGE_TOLERANCE &&
  Number(value.height) >= MIN_CROP_FRACTION - EDGE_TOLERANCE &&
  Number(value.x) + Number(value.width) <= 1 + EDGE_TOLERANCE &&
  Number(value.y) + Number(value.height) <= 1 + EDGE_TOLERANCE;

export const isFullFrame = (rect: CropRect): boolean => rect.x === 0 && rect.y === 0 && rect.width === 1 && rect.height === 1;

/** One axis of a crop in whole pixels: integer edges held inside `size`, at least one pixel apart. */
function pixelSpan(start: number, extent: number, size: number): { start: number; extent: number } {
  const first = clamp(Math.round(start * size), 0, size - 1);
  const last = clamp(Math.round((start + extent) * size), first + 1, size);
  return { start: first, extent: last - first };
}

/** The crop in whole pixels of a `frameWidth` x `frameHeight` frame: never empty, never past an edge. */
export function cropPixels(rect: CropRect, frameWidth: number, frameHeight: number): { x: number; y: number; width: number; height: number } {
  const across = pixelSpan(rect.x, rect.width, frameWidth);
  const down = pixelSpan(rect.y, rect.height, frameHeight);
  return { x: across.start, y: down.start, width: across.extent, height: down.extent };
}

/** The same region after the frame turns a quarter clockwise (1) or anticlockwise (-1) on screen. */
export function turnCrop(rect: CropRect, direction: 1 | -1): CropRect {
  return direction === 1
    ? { x: 1 - rect.y - rect.height, y: rect.x, width: rect.height, height: rect.width }
    : { x: rect.y, y: 1 - rect.x - rect.width, width: rect.height, height: rect.width };
}

/** The same region after the frame is mirrored left-right on screen. */
export const mirrorCropHorizontally = (rect: CropRect): CropRect => ({ ...rect, x: 1 - rect.x - rect.width });

/** The same region after the frame is mirrored top-bottom on screen. */
export const mirrorCropVertically = (rect: CropRect): CropRect => ({ ...rect, y: 1 - rect.y - rect.height });

/** The aspect a named choice locks to, in pixels (width / height), or null for a free crop. */
export function aspectRatio(name: CropAspectName, frameWidth: number, frameHeight: number): number | null {
  const choice = CROP_ASPECTS.find((aspect) => aspect.name === name)?.ratio ?? null;
  return choice === "original" ? frameWidth / frameHeight : choice;
}

/** The largest centred crop of `ratio` (pixels, width / height); on a frame too elongated for it, the minimum size wins. */
export function fitAspect(ratio: number, frameWidth: number, frameHeight: number): CropRect {
  const width = clamp((ratio * frameHeight) / frameWidth, MIN_CROP_FRACTION, 1);
  const height = clamp(frameWidth / (ratio * frameHeight), MIN_CROP_FRACTION, 1);
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height };
}

function moved(rect: CropRect, dx: number, dy: number): CropRect {
  return { ...rect, x: clamp(rect.x + dx, 0, 1 - rect.width), y: clamp(rect.y + dy, 0, 1 - rect.height) };
}

/** Width and height a corner drag asks for, held to the frame and, when locked, to `heightPerWidth`. */
type Size = { width: number; height: number };

/** Under a lock, the width the drag asks for along whichever axis it moved further, so a vertical drag resizes too. */
function lockedWidth(wanted: Size, current: Size, heightPerWidth: number): number {
  const fromWidth = wanted.width - current.width;
  const fromHeight = wanted.height / heightPerWidth - current.width;
  return current.width + (Math.abs(fromHeight) > Math.abs(fromWidth) ? fromHeight : fromWidth);
}

function cornerSize(wanted: Size, current: Size, room: Size, heightPerWidth: number | null) {
  if (heightPerWidth === null) {
    return { width: clamp(wanted.width, MIN_CROP_FRACTION, room.width), height: clamp(wanted.height, MIN_CROP_FRACTION, room.height) };
  }
  const smallest = Math.max(MIN_CROP_FRACTION, MIN_CROP_FRACTION / heightPerWidth);
  const largest = Math.min(room.width, room.height / heightPerWidth);
  const width = clamp(lockedWidth(wanted, current, heightPerWidth), Math.min(smallest, largest), largest);
  return { width, height: width * heightPerWidth };
}

/** The crop after dragging `handle` by (`dx`, `dy`): a corner moves with the opposite one fixed, keeping a locked `ratio`. */
export function dragCrop(
  rect: CropRect,
  handle: CropHandle,
  dx: number,
  dy: number,
  lock: { ratio: number; frameWidth: number; frameHeight: number } | null,
): CropRect {
  if (handle === "move") return moved(rect, dx, dy);
  const east = handle.endsWith("e");
  const south = handle.startsWith("s");
  const anchorX = east ? rect.x : rect.x + rect.width;
  const anchorY = south ? rect.y : rect.y + rect.height;
  const room = { width: east ? 1 - anchorX : anchorX, height: south ? 1 - anchorY : anchorY };
  const wanted = { width: rect.width + (east ? dx : -dx), height: rect.height + (south ? dy : -dy) };
  const heightPerWidth = lock ? lock.frameWidth / (lock.frameHeight * lock.ratio) : null;
  const { width, height } = cornerSize(wanted, { width: rect.width, height: rect.height }, room, heightPerWidth);
  // A lock the frame cannot honour at the minimum size gives way to the minimum, as `fitAspect` does.
  return normalizeCrop({ x: east ? anchorX : anchorX - width, y: south ? anchorY : anchorY - height, width, height });
}
