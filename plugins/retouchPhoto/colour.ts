import type { Adjustments } from "./adjustments.js";

const PERCENT = 100;
const CHANNEL_MAX = 255;
const LEVELS = 256;
const SEXTANT_DEGREES = 60;
// Rec. 709 luma weights.
const LUMA_R = 0.2126;
const LUMA_G = 0.7152;
const LUMA_B = 0.0722;
// At full vibrance a fully muted colour's distance from grey grows by this factor (on top of 1).
const VIBRANCE_GAIN = 1;
// Skin-like colours (red above green above blue) take this share of the vibrance, so faces do not go orange.
const SKIN_SHARE = 0.4;
// At full amount a split-toning tint moves a channel by up to this many levels.
const TINT_LEVELS = 40;

export type Rgb = [number, number, number];

export const luma = (red: number, green: number, blue: number): number => LUMA_R * red + LUMA_G * green + LUMA_B * blue;

/** How saturated a colour already is, 0 (grey) to 1 (as vivid as the channels allow). */
const saturationOf = (red: number, green: number, blue: number): number => (Math.max(red, green, blue) - Math.min(red, green, blue)) / CHANNEL_MAX;

const isSkinLike = (red: number, green: number, blue: number): boolean => red > green && green > blue;

/** The vibrance factor for one colour: a saturation gain that shrinks as the colour is already vivid, and for skin. */
export function vibranceFactor(red: number, green: number, blue: number, vibrance: number): number {
  const reach = 1 - saturationOf(red, green, blue);
  const share = isSkinLike(red, green, blue) ? SKIN_SHARE : 1;
  return 1 + (vibrance / PERCENT) * VIBRANCE_GAIN * reach * share;
}

/** A fully saturated colour of `hue` degrees, its luma taken out, so adding it tints without brightening. */
export function hueTint(hue: number): Rgb {
  const sector = (((hue % 360) + 360) % 360) / SEXTANT_DEGREES;
  const rising = sector % 1;
  const ramps: Rgb[] = [
    [1, rising, 0],
    [1 - rising, 1, 0],
    [0, 1, rising],
    [0, 1 - rising, 1],
    [rising, 0, 1],
    [1, 0, 1 - rising],
  ];
  const [red, green, blue] = ramps[Math.floor(sector)] ?? [1, 0, 0];
  const grey = luma(red, green, blue);
  return [red - grey, green - grey, blue - grey];
}

export const hasSplitToning = (adjustments: Adjustments): boolean => adjustments.shadowTintAmount !== 0 || adjustments.highlightTintAmount !== 0;

/** For each luma level, the shift split toning adds to red, green and blue: the shadow tint fading out towards white,
 *  the highlight tint towards black, with the crossing point moved by the balance. */
export function splitToningTable(adjustments: Adjustments): Float32Array {
  const table = new Float32Array(LEVELS * 3);
  if (!hasSplitToning(adjustments)) return table;
  const shadow = hueTint(adjustments.shadowTintHue).map((channel) => channel * (adjustments.shadowTintAmount / PERCENT) * TINT_LEVELS);
  const highlight = hueTint(adjustments.highlightTintHue).map((channel) => channel * (adjustments.highlightTintAmount / PERCENT) * TINT_LEVELS);
  // Balance moves the point where the two tints hand over: positive gives the highlights more of the range.
  const crossing = 0.5 - adjustments.splitToningBalance / PERCENT / 2;
  Array.from({ length: LEVELS }, (_unused, level) => {
    const position = level / (LEVELS - 1);
    const shadowWeight = position < crossing ? 1 - position / crossing : 0;
    const highlightWeight = position > crossing ? (position - crossing) / (1 - crossing) : 0;
    [0, 1, 2].forEach((channel) => {
      table[level * 3 + channel] = (shadow[channel] ?? 0) * shadowWeight + (highlight[channel] ?? 0) * highlightWeight;
    });
  });
  return table;
}

/** The largest share (0..1) of `shift` that keeps every channel of `base` inside 0..255, so adding it cannot clip a
 *  channel — clipping would change the luma the shift was built to keep. `base` is already inside the range. */
export function inGamutShare(base: Rgb, shift: Rgb): number {
  return base.reduce((share, value, channel) => {
    const move = shift[channel] ?? 0;
    if (move > 0) return Math.min(share, (CHANNEL_MAX - value) / move);
    if (move < 0) return Math.min(share, value / -move);
    return share;
  }, 1);
}
