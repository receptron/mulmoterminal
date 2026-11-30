import { luma } from "./colour.js";

const RGBA_STRIDE = 4;
const CHANNEL_MAX = 255;
const LEVELS = 256;
const PERCENT = 100;
// A pixel this close to black or white counts as crushed or blown.
const CLIP_MARGIN = 3;
const LOW_PERCENTILE = 0.01;
const HIGH_PERCENTILE = 0.99;

/** What the card measures on a photo for the agent to weigh with what it sees. Levels are 0..255. */
export interface PhotoStats {
  meanLuma: number;
  lowLuma: number;
  highLuma: number;
  crushedPercent: number;
  blownPercent: number;
  /** Mean red minus blue: positive is warm, negative cool. */
  warmth: number;
  /** Mean green minus the mean of red and blue: positive is a green cast, negative magenta. */
  greenCast: number;
  /** Mean (max - min) over the channels, as a percent of the range. */
  saturationPercent: number;
}

/** The level below which `share` of the histogram's pixels fall. */
function percentile(histogram: Uint32Array, total: number, share: number): number {
  const target = total * share;
  const found = { level: LEVELS - 1, seen: 0 };
  for (let level = 0; level < LEVELS; level += 1) {
    found.seen += histogram[level] ?? 0;
    if (found.seen >= target) return level;
  }
  return found.level;
}

const rounded = (value: number): number => Math.round(value * 10) / 10;

/** Brightness, clipping, cast and saturation of the visible pixels of an RGBA frame. */
export function photoStats(rgba: Uint8ClampedArray): PhotoStats {
  const histogram = new Uint32Array(LEVELS);
  const sums = { luma: 0, warmth: 0, green: 0, spread: 0, visible: 0 };
  // An indexed loop on purpose: this runs over every pixel of the preview.
  for (let offset = 0; offset < rgba.length; offset += RGBA_STRIDE) {
    // Only what can be seen is measured: a fully transparent pixel reads as black and would pass for a shadow.
    // A partly transparent one counts in full, as it shows its colour.
    if ((rgba[offset + 3] ?? 0) === 0) continue;
    sums.visible += 1;
    const red = rgba[offset] ?? 0;
    const green = rgba[offset + 1] ?? 0;
    const blue = rgba[offset + 2] ?? 0;
    const level = luma(red, green, blue);
    const bucket = Math.min(LEVELS - 1, Math.round(level));
    histogram[bucket] = (histogram[bucket] ?? 0) + 1;
    sums.luma += level;
    sums.warmth += red - blue;
    sums.green += green - (red + blue) / 2;
    sums.spread += Math.max(red, green, blue) - Math.min(red, green, blue);
  }
  const total = sums.visible;
  const share = (from: number, to: number) => (Array.from(histogram.subarray(from, to)).reduce((sum, count) => sum + count, 0) / Math.max(1, total)) * PERCENT;
  return {
    meanLuma: rounded(sums.luma / Math.max(1, total)),
    lowLuma: percentile(histogram, total, LOW_PERCENTILE),
    highLuma: percentile(histogram, total, HIGH_PERCENTILE),
    crushedPercent: rounded(share(0, CLIP_MARGIN + 1)),
    blownPercent: rounded(share(CHANNEL_MAX - CLIP_MARGIN, LEVELS)),
    warmth: rounded(sums.warmth / Math.max(1, total)),
    greenCast: rounded(sums.green / Math.max(1, total)),
    saturationPercent: rounded((sums.spread / Math.max(1, total) / CHANNEL_MAX) * PERCENT),
  };
}
