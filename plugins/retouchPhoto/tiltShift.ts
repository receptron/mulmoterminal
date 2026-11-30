import type { Adjustments } from "./adjustments.js";
import { blurChannel, radiusFor } from "./detail.js";

const RGBA_STRIDE = 4;
const PERCENT = 100;
const DEGREES_PER_HALF_TURN = 180;
// At full strength the blur outside the band has this radius on a 1600px-long photo, scaled with it.
const MAX_BLUR_RADIUS_PX = 24;
// The sharp band's half-height as a share of the frame's height, at width 0; width ±100 halves or doubles it.
const BAND_HALF = 0.12;
// How far past the band's edge (as a share of the frame's height) the blur takes to reach full strength.
const FEATHER = 0.15;
const WEIGHT_LEVELS = 255;

export const hasTiltShift = (adjustments: Adjustments): boolean => adjustments.tiltShift !== 0;

/** The sharp band in a frame: its centre as a share of width/height, its half-height as a share of height, and its angle. */
export interface TiltShiftBand {
  centreX: number;
  centreY: number;
  halfHeight: number;
  angleDegrees: number;
}

/** Where the sharp band sits: position moves it up (negative) or down, width narrows or widens it, angle turns it clockwise. */
export function tiltShiftBand(adjustments: Adjustments): TiltShiftBand {
  return {
    centreX: 0.5,
    centreY: 0.5 + adjustments.tiltShiftPosition / PERCENT / 2,
    halfHeight: BAND_HALF * Math.pow(2, adjustments.tiltShiftWidth / PERCENT),
    angleDegrees: adjustments.tiltShiftAngle,
  };
}

/** CSS for the guide that marks the band's edges over a frame `aspect` (width / height) wide: the same centre, height and
 *  angle the blur uses. Heights are percentages of the frame's height, which is what the band's height is measured in. */
export function tiltShiftGuideStyle(band: TiltShiftBand, aspect: number): Record<string, string> {
  // Twice the diagonal, in frame widths, so both ends stay off the frame from any centre inside it, at any angle.
  const length = 2 * Math.sqrt(1 + 1 / (aspect * aspect));
  return {
    left: `${band.centreX * PERCENT}%`,
    top: `${band.centreY * PERCENT}%`,
    width: `${length * PERCENT}%`,
    height: `${2 * band.halfHeight * PERCENT}%`,
    transform: `translate(-50%, -50%) rotate(${band.angleDegrees}deg)`,
  };
}

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** Distance across the band (along its normal) in frame heights, as a start and a per-pixel step along a row. */
function acrossRow(y: number, width: number, height: number, band: TiltShiftBand): { start: number; step: number } {
  const radians = (band.angleDegrees * Math.PI) / DEGREES_PER_HALF_TURN;
  const step = -Math.sin(radians) / height;
  return { start: (-band.centreX * width * -Math.sin(radians) + (y - band.centreY * height) * Math.cos(radians)) / height, step };
}

const weightAt = (across: number, band: TiltShiftBand): number => smoothstep(band.halfHeight, band.halfHeight + FEATHER, Math.abs(across));

/** How blurred a pixel at (x, y) of a `width` x `height` frame is: 0 inside the band, 1 well outside it. */
export function tiltShiftWeight(x: number, y: number, width: number, height: number, band: TiltShiftBand): number {
  const { start, step } = acrossRow(y, width, height, band);
  return weightAt(start + step * x, band);
}

/** The tilt-shift on an RGBA frame IN PLACE: the frame blurred once per channel, mixed in by each pixel's distance from the band. */
export function applyTiltShift(rgba: Uint8ClampedArray, width: number, height: number, adjustments: Adjustments): void {
  if (!hasTiltShift(adjustments)) return;
  const radius = radiusFor((MAX_BLUR_RADIUS_PX * adjustments.tiltShift) / PERCENT, Math.max(width, height));
  const band = tiltShiftBand(adjustments);
  // Weights are a frame's size in bytes (0..255), computed once and shared by the three channels.
  const weights = new Uint8ClampedArray(width * height);
  // Indexed loops on purpose: these run once per pixel of a full-resolution photo.
  for (let y = 0; y < height; y += 1) {
    const { start, step } = acrossRow(y + 0.5, width, height, band);
    for (let x = 0; x < width; x += 1) weights[y * width + x] = weightAt(start + step * (x + 0.5), band) * WEIGHT_LEVELS;
  }
  const values = new Uint8ClampedArray(width * height);
  [0, 1, 2].forEach((channel) => {
    for (let pixel = 0; pixel < values.length; pixel += 1) values[pixel] = rgba[pixel * RGBA_STRIDE + channel] ?? 0;
    const blurred = blurChannel(values, width, height, radius);
    for (let pixel = 0; pixel < values.length; pixel += 1) {
      const sharp = values[pixel] ?? 0;
      rgba[pixel * RGBA_STRIDE + channel] = sharp + (((blurred[pixel] ?? sharp) - sharp) * (weights[pixel] ?? 0)) / WEIGHT_LEVELS;
    }
  });
}
