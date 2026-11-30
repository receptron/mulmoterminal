import { isRecord } from "../../common/isRecord.js";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS, normalizeAdjustments, type AdjustmentName, type Adjustments } from "./adjustments.js";
import { applyAdjustments } from "./pixels.js";
import type { CropRect } from "./crop.js";

const RGBA_STRIDE = 4;
const PERCENT = 100;
const DEGREES_PER_HALF_TURN = 180;
export const MAX_MASKS = 8;
export const MAX_NAME_LENGTH = 40;
// The smallest ellipse radius, as a share of the frame, so a mask can never collapse to nothing.
const MIN_RADIUS = 0.01;

/** A gradient from full effect at (x1, y1) to none at (x2, y2), constant beyond either end. Fractions of the frame. */
export interface LinearShape {
  kind: "linear";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** An ellipse at (cx, cy) with radii as shares of the frame's width and height, turned clockwise by `angle` degrees;
 *  full effect inside, fading out over `feather` percent of the radius, or the reverse when inverted. */
export interface RadialShape {
  kind: "radial";
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  angle: number;
  feather: number;
  invert: boolean;
}

export type MaskShape = LinearShape | RadialShape;

/** A named part of the photo with its own adjustments, laid over the global ones. */
export interface Mask {
  name: string;
  shape: MaskShape;
  adjustments: Partial<Adjustments>;
}

/** What a mask can adjust: the per-pixel light and colour, not detail or effects, which depend on neighbours or position. */
export const MASKABLE: readonly AdjustmentName[] = ADJUSTMENT_SPECS.filter((spec) => spec.group === "light" || spec.group === "colour").map(
  (spec) => spec.name,
);

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const isUsableNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const fraction = (value: unknown, fallback: number): number => (isUsableNumber(value) ? clamp(value, 0, 1) : fallback);

/** Any input to a usable shape, held to the frame and its ranges; null when the kind is unknown. */
export function normalizeShape(raw: unknown): MaskShape | null {
  if (!isRecord(raw)) return null;
  if (raw.kind === "linear") {
    return { kind: "linear", x1: fraction(raw.x1, 0.5), y1: fraction(raw.y1, 0), x2: fraction(raw.x2, 0.5), y2: fraction(raw.y2, 0.5) };
  }
  if (raw.kind !== "radial") return null;
  return {
    kind: "radial",
    cx: fraction(raw.cx, 0.5),
    cy: fraction(raw.cy, 0.5),
    rx: clamp(fraction(raw.rx, 0.25), MIN_RADIUS, 1),
    ry: clamp(fraction(raw.ry, 0.25), MIN_RADIUS, 1),
    angle: isUsableNumber(raw.angle) ? clamp(raw.angle, -DEGREES_PER_HALF_TURN, DEGREES_PER_HALF_TURN) : 0,
    feather: isUsableNumber(raw.feather) ? clamp(raw.feather, 0, PERCENT) : 50,
    invert: raw.invert === true,
  };
}

/** A mask's adjustments held to the maskable keys and their ranges; a key it does not set is left out. */
function maskAdjustments(raw: unknown): Partial<Adjustments> {
  const source = isRecord(raw) ? raw : {};
  const normalized = normalizeAdjustments(source);
  return Object.fromEntries(MASKABLE.filter((name) => isUsableNumber(source[name])).map((name) => [name, normalized[name]]));
}

/** Any input to at most MAX_MASKS usable masks: one without a known shape is dropped, a missing name gets one. */
export function normalizeMasks(raw: unknown): Mask[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry, index): Mask | null => {
      if (!isRecord(entry)) return null;
      const shape = normalizeShape(entry.shape);
      if (!shape) return null;
      const name = typeof entry.name === "string" && entry.name.trim() !== "" ? entry.name.trim().slice(0, MAX_NAME_LENGTH) : `mask ${index + 1}`;
      return { name, shape, adjustments: maskAdjustments(entry.adjustments) };
    })
    .filter((mask): mask is Mask => mask !== null)
    .slice(0, MAX_MASKS);
}

/** Exactly what `normalizeMasks` produces: a stored card's masks are untrusted JSON. */
export const isMasksShape = (value: unknown): value is Mask[] =>
  Array.isArray(value) && value.length <= MAX_MASKS && JSON.stringify(normalizeMasks(value)) === JSON.stringify(value);

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  // A zero-width edge (feather 0) is a hard step; the division below would give NaN exactly on it.
  if (edge1 <= edge0) return x < edge0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** A mask's weight as a function of (x, y) in fractions of a `width` x `height` frame, with what does not depend on
 *  the point (the direction, the angle's sine and cosine) worked out once rather than per pixel. */
export function maskWeigher(shape: MaskShape, width: number, height: number): (x: number, y: number) => number {
  if (shape.kind === "linear") {
    // Measured in pixels, so the gradient's direction is the same on screen whatever the frame's shape.
    const dx = (shape.x2 - shape.x1) * width;
    const dy = (shape.y2 - shape.y1) * height;
    const length = dx * dx + dy * dy;
    if (length === 0) return () => 1;
    return (x, y) => 1 - smoothstep(0, 1, ((x - shape.x1) * width * dx + (y - shape.y1) * height * dy) / length);
  }
  const radians = (shape.angle * Math.PI) / DEGREES_PER_HALF_TURN;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const radiusX = shape.rx * width;
  const radiusY = shape.ry * height;
  const featherStart = 1 - shape.feather / PERCENT;
  return (x, y) => {
    const px = (x - shape.cx) * width;
    const py = (y - shape.cy) * height;
    const u = (px * cos + py * sin) / radiusX;
    const v = (-px * sin + py * cos) / radiusY;
    const inside = 1 - smoothstep(featherStart, 1, Math.sqrt(u * u + v * v));
    return shape.invert ? 1 - inside : inside;
  };
}

/** How much of a mask reaches the point (x, y), given as fractions of a `width` x `height` frame: 0 to 1. */
export const maskWeight = (shape: MaskShape, x: number, y: number, width: number, height: number): number => maskWeigher(shape, width, height)(x, y);

export const hasMasks = (masks: readonly Mask[]): boolean => masks.some((mask) => Object.keys(mask.adjustments).length > 0);

/** Each mask's adjustments on an RGBA frame IN PLACE, blended in by the mask's weight at each pixel. Alpha is left alone. */
export function applyMasks(rgba: Uint8ClampedArray, width: number, height: number, masks: readonly Mask[]): void {
  masks.forEach((mask) => {
    if (Object.keys(mask.adjustments).length === 0) return;
    const adjusted = new Uint8ClampedArray(rgba);
    const weightAt = maskWeigher(mask.shape, width, height);
    applyAdjustments(adjusted, { ...NEUTRAL_ADJUSTMENTS, ...mask.adjustments });
    // Indexed loops on purpose: this runs once per pixel of a full-resolution photo, per mask.
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const weight = weightAt((x + 0.5) / width, (y + 0.5) / height);
        if (weight === 0) continue;
        const offset = (y * width + x) * RGBA_STRIDE;
        for (let channel = 0; channel < 3; channel += 1) {
          const before = rgba[offset + channel] ?? 0;
          rgba[offset + channel] = before + ((adjusted[offset + channel] ?? before) - before) * weight;
        }
      }
    }
  });
}

/** How much of any mask reaches each pixel (the strongest), for the overlay that shows where the masks are. */
export function maskCoverage(width: number, height: number, masks: readonly Mask[]): Float32Array {
  const coverage = new Float32Array(width * height);
  const weighers = masks.map((mask) => maskWeigher(mask.shape, width, height));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      coverage[y * width + x] = weighers.reduce((strongest, weightAt) => Math.max(strongest, weightAt((x + 0.5) / width, (y + 0.5) / height)), 0);
    }
  }
  return coverage;
}

/** The masks moved from the cropped frame they are set in to the whole frame `crop` cuts from — for the card's
 *  crop editing, which shows the whole frame — so each still sits on the same part of the photo. */
export function masksInWholeFrame(masks: readonly Mask[], crop: CropRect): Mask[] {
  const toX = (x: number) => crop.x + x * crop.width;
  const toY = (y: number) => crop.y + y * crop.height;
  return masks.map((mask) => {
    const { shape } = mask;
    if (shape.kind === "linear") return { ...mask, shape: { ...shape, x1: toX(shape.x1), y1: toY(shape.y1), x2: toX(shape.x2), y2: toY(shape.y2) } };
    return { ...mask, shape: { ...shape, cx: toX(shape.cx), cy: toY(shape.cy), rx: shape.rx * crop.width, ry: shape.ry * crop.height } };
  });
}
