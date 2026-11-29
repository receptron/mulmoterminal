import type { Adjustments } from "./adjustments";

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
// Rec. 709 luma weights.
const LUMA_R = 0.2126;
const LUMA_G = 0.7152;
const LUMA_B = 0.0722;

type ChannelLut = Uint8ClampedArray;

const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** The tone curve shared by every channel, on a 0..1 value already scaled by its channel gain. */
function toneCurve(value: number, adjustments: Adjustments): number {
  const exposed = value * Math.pow(2, adjustments.exposure / DISPLAY_GAMMA);
  const highlightWeight = smoothstep(MID_GRAY, 1, exposed);
  const shadowWeight = 1 - smoothstep(0, MID_GRAY, exposed);
  const toned = exposed + (adjustments.highlights / PERCENT) * TONE_RANGE * highlightWeight + (adjustments.shadows / PERCENT) * TONE_RANGE * shadowWeight;
  return (toned - MID_GRAY) * (1 + adjustments.contrast / PERCENT) + MID_GRAY;
}

/** Per-channel gains for white balance: warmer raises red and lowers blue, a positive tint lowers green. */
function channelGains(adjustments: Adjustments): [number, number, number] {
  const warmth = (adjustments.temperature / PERCENT) * WHITE_BALANCE_RANGE;
  const tint = (adjustments.tint / PERCENT) * WHITE_BALANCE_RANGE;
  return [1 + warmth, 1 - tint, 1 - warmth];
}

/** One lookup table per channel holding everything that does not mix channels. */
export function buildChannelLuts(adjustments: Adjustments): [ChannelLut, ChannelLut, ChannelLut] {
  const build = (gain: number): ChannelLut =>
    Uint8ClampedArray.from({ length: CHANNEL_LEVELS }, (_unused, level) => toneCurve((level / CHANNEL_MAX) * gain, adjustments) * CHANNEL_MAX);
  const [red, green, blue] = channelGains(adjustments);
  return [build(red), build(green), build(blue)];
}

/** Applies the adjustments to RGBA pixels IN PLACE. Alpha is left alone. */
export function applyAdjustments(rgba: Uint8ClampedArray, adjustments: Adjustments): void {
  const [lutR, lutG, lutB] = buildChannelLuts(adjustments);
  const saturationFactor = 1 + adjustments.saturation / PERCENT;
  const mixesChannels = adjustments.saturation !== 0;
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
    const luma = LUMA_R * red + LUMA_G * green + LUMA_B * blue;
    rgba[offset] = luma + (red - luma) * saturationFactor;
    rgba[offset + 1] = luma + (green - luma) * saturationFactor;
    rgba[offset + 2] = luma + (blue - luma) * saturationFactor;
  }
}
