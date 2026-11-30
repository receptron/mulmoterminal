import type { Adjustments } from "./adjustments.js";

const RGBA_STRIDE = 4;
const PERCENT = 100;
const CHANNEL_MAX = 255;

// Where the vignette starts to fall off, as a distance from the centre (1 is the frame's edge on its axis),
// at midpoint -100 and +100; it reaches full strength VIGNETTE_FEATHER further out.
const VIGNETTE_START_NEAR = 0.2;
const VIGNETTE_START_FAR = 1.1;
const VIGNETTE_FEATHER = 0.7;
// At full strength a darkening vignette keeps this little of the corner's light; a lightening one goes this far to white.
const VIGNETTE_DARKEST = 0.2;
const VIGNETTE_LIGHTEST = 0.6;
// At roundness -100 the shape's exponent; 2 is an ellipse, higher is squarer.
const SQUAREST_EXPONENT = 6;
const ELLIPSE_EXPONENT = 2;
// At full grain a pixel moves by up to this fraction of the range.
const GRAIN_STRENGTH = 0.15;
// The grain is laid out on this many cells along the photo's long edge, whatever its size in pixels.
const GRAIN_REFERENCE_EDGE_PX = 1600;

export const hasEffects = (adjustments: Adjustments): boolean => adjustments.vignette !== 0 || adjustments.grain !== 0;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** The vignette's shape over a `width` x `height` frame: its exponent and the radius it uses on each axis. */
function vignetteShape(width: number, height: number, roundness: number): { exponent: number; radiusX: number; radiusY: number } {
  const round = Math.max(0, roundness / PERCENT);
  const shortHalf = Math.min(width, height) / 2;
  return {
    exponent: ELLIPSE_EXPONENT + Math.max(0, -roundness / PERCENT) * (SQUAREST_EXPONENT - ELLIPSE_EXPONENT),
    radiusX: width / 2 + (shortHalf - width / 2) * round,
    radiusY: height / 2 + (shortHalf - height / 2) * round,
  };
}

/** One axis's share of the distance from the centre, raised to the shape's exponent, for each pixel along it. */
function axisTerms(length: number, radius: number, exponent: number): Float64Array {
  return Float64Array.from({ length }, (_unused, position) => Math.pow(Math.abs(position + 0.5 - length / 2) / radius, exponent));
}

/** How far (x, y) is from the centre of a `width` x `height` frame, in the vignette's shape: 1 on an edge's midpoint. */
export function vignetteDistance(x: number, y: number, width: number, height: number, roundness: number): number {
  const { exponent, radiusX, radiusY } = vignetteShape(width, height, roundness);
  return Math.pow(Math.pow(Math.abs(x - width / 2) / radiusX, exponent) + Math.pow(Math.abs(y - height / 2) / radiusY, exponent), 1 / exponent);
}

/** How much of the vignette reaches a point that far out (0 at the centre, 1 past the feather). */
export function vignetteWeight(distance: number, midpoint: number): number {
  const start = VIGNETTE_START_NEAR + ((midpoint / PERCENT + 1) / 2) * (VIGNETTE_START_FAR - VIGNETTE_START_NEAR);
  return smoothstep(start, start + VIGNETTE_FEATHER, distance);
}

/** A channel value under the vignette: negative amounts darken towards black, positive lighten towards white. */
export function vignetted(value: number, amount: number, weight: number): number {
  const strength = (Math.abs(amount) / PERCENT) * weight;
  return amount < 0 ? value * (1 - strength * (1 - VIGNETTE_DARKEST)) : value + (CHANNEL_MAX - value) * strength * VIGNETTE_LIGHTEST;
}

/** A repeatable value in -1..1 for a grain cell, so the same photo always gets the same grain. */
export function grainNoise(cellX: number, cellY: number): number {
  const mixed = Math.imul(cellX, 0x27d4eb2d) ^ Math.imul(cellY, 0x165667b1);
  const scrambled = Math.imul(mixed ^ (mixed >>> 15), 0x85ebca6b);
  return (((scrambled ^ (scrambled >>> 13)) >>> 0) / 0xffffffff) * 2 - 1;
}

/** The grain cell a pixel falls in: its position as a share of the long edge, in GRAIN_REFERENCE_EDGE_PX cells, so the same
 *  spot of the photo lands in the same cell at any size. */
export const grainCell = (position: number, longEdge: number): number => Math.floor((position * GRAIN_REFERENCE_EDGE_PX) / longEdge);

// The weight depends only on columnTerm + rowTerm, so it is read from a table over that sum rather than computed per pixel.
const WEIGHT_TABLE_SIZE = 4096;

/** The vignette's weight at a pixel, from the per-column and per-row terms; built once per frame, read per pixel. */
type WeightAt = (x: number, y: number) => number;

function vignetteWeightAt(width: number, height: number, adjustments: Adjustments): WeightAt {
  if (adjustments.vignette === 0) return () => 0;
  const { exponent, radiusX, radiusY } = vignetteShape(width, height, adjustments.vignetteRoundness);
  const columns = axisTerms(width, radiusX, exponent);
  const rows = axisTerms(height, radiusY, exponent);
  const step = (Math.max(...columns) + Math.max(...rows)) / (WEIGHT_TABLE_SIZE - 1) || 1;
  const table = Float32Array.from({ length: WEIGHT_TABLE_SIZE }, (_unused, slot) =>
    vignetteWeight(Math.pow(slot * step, 1 / exponent), adjustments.vignetteMidpoint),
  );
  return (x, y) => {
    const position = ((columns[x] ?? 0) + (rows[y] ?? 0)) / step;
    const lower = Math.floor(position);
    const below = table[lower] ?? 0;
    return below + ((table[lower + 1] ?? below) - below) * (position - lower);
  };
}

/** Vignette and grain on an RGBA frame IN PLACE; both depend on where a pixel is in the finished frame. Alpha is left alone. */
export function applyEffects(rgba: Uint8ClampedArray, width: number, height: number, adjustments: Adjustments): void {
  // Weights come per pixel from a table, never as a frame-sized map: a full-resolution save is large enough already.
  const weightAt = vignetteWeightAt(width, height, adjustments);
  const longEdge = Math.max(width, height);
  const grain = (adjustments.grain / PERCENT) * GRAIN_STRENGTH * CHANNEL_MAX;
  // Indexed loops on purpose: this runs once per pixel of a full-resolution photo.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const weight = weightAt(x, y);
      const noise = adjustments.grain === 0 ? 0 : grainNoise(grainCell(x, longEdge), grainCell(y, longEdge)) * grain;
      const offset = (y * width + x) * RGBA_STRIDE;
      rgba[offset] = vignetted(rgba[offset] ?? 0, adjustments.vignette, weight) + noise;
      rgba[offset + 1] = vignetted(rgba[offset + 1] ?? 0, adjustments.vignette, weight) + noise;
      rgba[offset + 2] = vignetted(rgba[offset + 2] ?? 0, adjustments.vignette, weight) + noise;
    }
  }
}
