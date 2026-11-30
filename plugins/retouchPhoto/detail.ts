import type { Adjustments } from "./adjustments.js";

const RGBA_STRIDE = 4;
const PERCENT = 100;
const CHANNELS = [0, 1, 2] as const;
// Rec. 709 luma weights.
const LUMA_R = 0.2126;
const LUMA_G = 0.7152;
const LUMA_B = 0.0722;
// Radii are set for a photo whose long edge is this many pixels and scale with it, so the preview and the
// full-resolution save get the same effect at their own sizes.
const REFERENCE_EDGE_PX = 1600;
const SHARPNESS_RADIUS_PX = 1;
const DEFINITION_RADIUS_PX = 20;
const NOISE_RADIUS_PX = 2;
// At 100, sharpness adds this many times the fine detail back, and definition this many times the coarse detail.
const SHARPNESS_GAIN = 1.5;
const DEFINITION_GAIN = 0.6;
// A difference from the local average this large (in channel levels) counts as an edge, which noise reduction leaves alone.
const NOISE_EDGE_LEVELS = 24;
// Three box blurs in a row approximate a Gaussian.
const BOX_PASSES = 3;
const MID_GRAY = 127.5;

export const hasDetail = (adjustments: Adjustments): boolean => adjustments.sharpness !== 0 || adjustments.definition !== 0 || adjustments.noiseReduction !== 0;

/** A blur radius for a frame whose long edge is `longEdge`, scaled from its size at the reference edge; at least 1. */
export const radiusFor = (referenceRadius: number, longEdge: number): number => Math.max(1, Math.round((referenceRadius * longEdge) / REFERENCE_EDGE_PX));

/** One box-blur pass along every row; samples past an end repeat the end value. */
function blurRows(source: Uint8ClampedArray, target: Uint8ClampedArray, width: number, height: number, radius: number): void {
  const span = 2 * radius + 1;
  const last = width - 1;
  // Indexed loops with a running sum on purpose: this walks every pixel of a full-resolution photo, per pass.
  for (let row = 0; row < height; row += 1) {
    const base = row * width;
    let sum = (source[base] ?? 0) * (radius + 1);
    for (let step = 1; step <= radius; step += 1) sum += source[base + Math.min(step, last)] ?? 0;
    for (let x = 0; x < width; x += 1) {
      target[base + x] = sum / span;
      sum += (source[base + Math.min(x + radius + 1, last)] ?? 0) - (source[base + Math.max(x - radius, 0)] ?? 0);
    }
  }
}

/** One box-blur pass down every column, walking rows so memory is read in order: a running sum per column. */
function blurColumns(source: Uint8ClampedArray, target: Uint8ClampedArray, width: number, height: number, radius: number): void {
  const span = 2 * radius + 1;
  const last = height - 1;
  const sums = new Int32Array(width);
  for (let x = 0; x < width; x += 1) {
    sums[x] = (source[x] ?? 0) * (radius + 1);
    for (let step = 1; step <= radius; step += 1) sums[x] = (sums[x] ?? 0) + (source[Math.min(step, last) * width + x] ?? 0);
  }
  for (let row = 0; row < height; row += 1) {
    const entering = Math.min(row + radius + 1, last) * width;
    const leaving = Math.max(row - radius, 0) * width;
    const base = row * width;
    for (let x = 0; x < width; x += 1) {
      target[base + x] = (sums[x] ?? 0) / span;
      sums[x] = (sums[x] ?? 0) + (source[entering + x] ?? 0) - (source[leaving + x] ?? 0);
    }
  }
}

/** A single channel blurred by `radius`, approximately Gaussian; the input is left alone. */
export function blurChannel(channel: Uint8ClampedArray, width: number, height: number, radius: number): Uint8ClampedArray {
  const current = new Uint8ClampedArray(channel);
  const scratch = new Uint8ClampedArray(channel.length);
  for (let pass = 0; pass < BOX_PASSES; pass += 1) {
    blurRows(current, scratch, width, height, radius);
    blurColumns(scratch, current, width, height, radius);
  }
  return current;
}

function channelOf(rgba: Uint8ClampedArray, channel: number): Uint8ClampedArray {
  const values = new Uint8ClampedArray(rgba.length / RGBA_STRIDE);
  for (let pixel = 0; pixel < values.length; pixel += 1) values[pixel] = rgba[pixel * RGBA_STRIDE + channel] ?? 0;
  return values;
}

function lumaOf(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const luma = new Uint8ClampedArray(rgba.length / RGBA_STRIDE);
  for (let pixel = 0; pixel < luma.length; pixel += 1) {
    const offset = pixel * RGBA_STRIDE;
    luma[pixel] = LUMA_R * (rgba[offset] ?? 0) + LUMA_G * (rgba[offset + 1] ?? 0) + LUMA_B * (rgba[offset + 2] ?? 0);
  }
  return luma;
}

// How much of the smoothing a pixel takes, by how far it is from its local average (index = difference + 255).
const SMOOTHNESS = Float32Array.from({ length: 2 * 255 + 1 }, (_unused, index) => Math.exp(-(((index - 255) / NOISE_EDGE_LEVELS) ** 2)));

/** Smooths each channel towards its local average where it differs only a little (noise), not across edges. */
function reduceNoise(rgba: Uint8ClampedArray, width: number, height: number, amount: number): void {
  const radius = radiusFor(NOISE_RADIUS_PX, Math.max(width, height));
  CHANNELS.forEach((channel) => {
    const values = channelOf(rgba, channel);
    const average = blurChannel(values, width, height, radius);
    for (let pixel = 0; pixel < values.length; pixel += 1) {
      const value = values[pixel] ?? 0;
      const difference = (average[pixel] ?? 0) - value;
      rgba[pixel * RGBA_STRIDE + channel] = value + amount * (SMOOTHNESS[difference + 255] ?? 0) * difference;
    }
  });
}

/** Adds fine detail (sharpness) and coarse local contrast (definition) back, both measured on luma so colours do not fringe. */
function enhanceDetail(rgba: Uint8ClampedArray, width: number, height: number, adjustments: Adjustments): void {
  const longEdge = Math.max(width, height);
  const luma = lumaOf(rgba);
  const fine = adjustments.sharpness === 0 ? luma : blurChannel(luma, width, height, radiusFor(SHARPNESS_RADIUS_PX, longEdge));
  const coarse = adjustments.definition === 0 ? luma : blurChannel(luma, width, height, radiusFor(DEFINITION_RADIUS_PX, longEdge));
  const sharpness = (adjustments.sharpness / PERCENT) * SHARPNESS_GAIN;
  const definition = (adjustments.definition / PERCENT) * DEFINITION_GAIN;
  for (let pixel = 0; pixel < luma.length; pixel += 1) {
    const level = luma[pixel] ?? 0;
    // Definition works on the midtones and fades towards black and white, which it would otherwise clip.
    const midtone = 1 - Math.abs(level - MID_GRAY) / MID_GRAY;
    const lift = sharpness * (level - (fine[pixel] ?? 0)) + definition * midtone * (level - (coarse[pixel] ?? 0));
    const offset = pixel * RGBA_STRIDE;
    rgba[offset] = (rgba[offset] ?? 0) + lift;
    rgba[offset + 1] = (rgba[offset + 1] ?? 0) + lift;
    rgba[offset + 2] = (rgba[offset + 2] ?? 0) + lift;
  }
}

/** Noise reduction, then sharpness and definition, on an RGBA frame IN PLACE. Alpha is left alone. */
export function applyDetail(rgba: Uint8ClampedArray, width: number, height: number, adjustments: Adjustments): void {
  if (adjustments.noiseReduction !== 0) reduceNoise(rgba, width, height, adjustments.noiseReduction / PERCENT);
  if (adjustments.sharpness !== 0 || adjustments.definition !== 0) enhanceDetail(rgba, width, height, adjustments);
}
