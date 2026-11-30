import type { Adjustments } from "./adjustments.js";
import { curveAt, type ChannelCurves } from "./filters.js";
import { hasSplitToning, inGamutShare, luma, splitToningTable, vibranceFactor, type Rgb } from "./colour.js";

const clampLevel = (value: number): number => Math.min(CHANNEL_MAX, Math.max(0, value));

const CHANNEL_LEVELS = 256;
const CHANNEL_MAX = CHANNEL_LEVELS - 1;
const RGBA_STRIDE = 4;
const PERCENT = 100;
// sRGB is roughly gamma 2.2, so scaling linear light by 2^ev scales the encoded value by 2^(ev/2.2).
const DISPLAY_GAMMA = 2.2;
// At ±100 a white-balance slider moves the red/blue (or green) gain by this fraction.
const WHITE_BALANCE_RANGE = 0.2;
// At ±100 highlights/shadows move the tones they cover by this much of the full range.
const TONE_RANGE = 0.25;
const MID_GRAY = 0.5;
// At ±100 the black or white point moves by this much of the full range.
const LEVELS_RANGE = 0.2;
// At ±100 brilliance moves the deepest shadows and brightest highlights by this much; under a third keeps it monotonic.
const BRILLIANCE_RANGE = 0.15;
// At ±100 brightness is a gamma of 2^∓1: the midtone moves about as far as one stop would move it.
const BRIGHTNESS_STOPS = 1;
// At full fade black rises to this much of the range, and white falls by FADE_DIM.
const FADE_LIFT = 0.2;
const FADE_DIM = 0.06;

type ChannelLut = Uint8ClampedArray;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const level = (value: number) => value / PERCENT;

/** Black point up crushes shadows to black, down lifts black to grey; white point up clips to white, down dims it. */
function levels(value: number, adjustments: Adjustments): number {
  const black = level(adjustments.blackPoint) * LEVELS_RANGE;
  const white = level(adjustments.whitePoint) * LEVELS_RANGE;
  const blacked = black >= 0 ? (value - black) / (1 - black) : -black + value * (1 + black);
  return white >= 0 ? blacked / (1 - white) : blacked * (1 + white);
}

function highlightsAndShadows(value: number, adjustments: Adjustments): number {
  const highlightWeight = smoothstep(MID_GRAY, 1, value);
  const shadowWeight = 1 - smoothstep(0, MID_GRAY, value);
  return value + level(adjustments.highlights) * TONE_RANGE * highlightWeight + level(adjustments.shadows) * TONE_RANGE * shadowWeight;
}

/** A whole-picture stand-in for brilliance: lift the shadows and hold back the highlights together. */
function brilliance(value: number, adjustments: Adjustments): number {
  const shadowWeight = 1 - smoothstep(0, MID_GRAY, value);
  const highlightWeight = smoothstep(MID_GRAY, 1, value);
  return value + level(adjustments.brilliance) * BRILLIANCE_RANGE * (shadowWeight - highlightWeight);
}

/** Brightness moves the midtones and leaves black and white where they are (a gamma curve). A tone outside 0..1
 *  passes through, so exposure's headroom still reaches contrast, which may bring it back into range. */
function brightness(value: number, adjustments: Adjustments): number {
  if (adjustments.brightness === 0 || value <= 0 || value >= 1) return value;
  return Math.pow(value, Math.pow(2, -level(adjustments.brightness) * BRIGHTNESS_STOPS));
}

/** Fade lifts black towards grey and brings white down a little, the washed-out print look. */
function fade(value: number, adjustments: Adjustments): number {
  const amount = level(adjustments.fade);
  return FADE_LIFT * amount + value * (1 - (FADE_LIFT + FADE_DIM) * amount);
}

/** The tone curve every channel shares; each step is non-decreasing, so the whole never swaps two tones. */
function toneCurve(value: number, adjustments: Adjustments): number {
  const exposed = value * Math.pow(2, adjustments.exposure / DISPLAY_GAMMA);
  const toned = brightness(brilliance(highlightsAndShadows(levels(exposed, adjustments), adjustments), adjustments), adjustments);
  return fade((toned - MID_GRAY) * (1 + level(adjustments.contrast)) + MID_GRAY, adjustments);
}

/** Per-channel gains for white balance: warmer raises red and lowers blue, a positive tint lowers green. */
function channelGains(adjustments: Adjustments): [number, number, number] {
  const warmth = (adjustments.temperature / PERCENT) * WHITE_BALANCE_RANGE;
  const tint = (adjustments.tint / PERCENT) * WHITE_BALANCE_RANGE;
  return [1 + warmth, 1 - tint, 1 - warmth];
}

/** A filter's per-channel curves, mixed in by `share` (0..1) after the tone curve. */
export type FilterCurves = { curves: ChannelCurves; share: number } | null;

/** One lookup table per channel holding everything that does not mix channels. */
export function buildChannelLuts(adjustments: Adjustments, filterCurves: FilterCurves = null): [ChannelLut, ChannelLut, ChannelLut] {
  const build = (gain: number, channel: number): ChannelLut =>
    Uint8ClampedArray.from({ length: CHANNEL_LEVELS }, (_unused, level) => {
      const toned = Math.min(1, Math.max(0, toneCurve((level / CHANNEL_MAX) * gain, adjustments)));
      const curve = filterCurves?.curves[channel];
      return (curve ? toned + filterCurves.share * (curveAt(curve, toned) - toned) : toned) * CHANNEL_MAX;
    });
  const [red, green, blue] = channelGains(adjustments);
  return [build(red, 0), build(green, 1), build(blue, 2)];
}

/** Applies the adjustments to RGBA pixels IN PLACE. Alpha is left alone. */
export function applyAdjustments(rgba: Uint8ClampedArray, adjustments: Adjustments, filterCurves: FilterCurves = null): void {
  const [lutR, lutG, lutB] = buildChannelLuts(adjustments, filterCurves);
  const saturationFactor = 1 + adjustments.saturation / PERCENT;
  const tints = splitToningTable(adjustments);
  const mixesChannels = adjustments.saturation !== 0 || adjustments.vibrance !== 0 || hasSplitToning(adjustments);
  // An indexed loop on purpose: this runs once per pixel of a full-resolution photo.
  for (let offset = 0; offset < rgba.length; offset += RGBA_STRIDE) {
    const red = lutR[rgba[offset] ?? 0] ?? 0;
    const green = lutG[rgba[offset + 1] ?? 0] ?? 0;
    const blue = lutB[rgba[offset + 2] ?? 0] ?? 0;
    if (!mixesChannels) {
      rgba[offset] = red;
      rgba[offset + 1] = green;
      rgba[offset + 2] = blue;
      continue;
    }
    const grey = luma(red, green, blue);
    // Saturation and vibrance both scale the distance from grey; vibrance by how muted the colour still is.
    const factor = saturationFactor * (adjustments.vibrance === 0 ? 1 : vibranceFactor(red, green, blue, adjustments.vibrance));
    const mixed: Rgb = [clampLevel(grey + (red - grey) * factor), clampLevel(grey + (green - grey) * factor), clampLevel(grey + (blue - grey) * factor)];
    const level = Math.round(clampLevel(grey)) * 3;
    const shift: Rgb = [tints[level] ?? 0, tints[level + 1] ?? 0, tints[level + 2] ?? 0];
    // The tint is shrunk until no channel would clip, so it keeps the pixel's luma even next to black or white.
    const share = inGamutShare(mixed, shift);
    rgba[offset] = mixed[0] + shift[0] * share;
    rgba[offset + 1] = mixed[1] + shift[1] * share;
    rgba[offset + 2] = mixed[2] + shift[2] * share;
  }
}
