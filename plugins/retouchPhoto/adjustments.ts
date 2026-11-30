import { isRecord } from "../../common/isRecord.js";

export const ADJUSTMENT_GROUPS = ["light", "colour", "detail", "effects"] as const;

export type AdjustmentGroup = (typeof ADJUSTMENT_GROUPS)[number];

/** In the order the card lists them, light first as phone editors do. */
export const ADJUSTMENT_SPECS = [
  { name: "exposure", label: "Exposure", group: "light", min: -3, max: 3, step: 0.05, unit: "EV" },
  { name: "brilliance", label: "Brilliance", group: "light", min: -100, max: 100, step: 1, unit: "" },
  { name: "highlights", label: "Highlights", group: "light", min: -100, max: 100, step: 1, unit: "" },
  { name: "shadows", label: "Shadows", group: "light", min: -100, max: 100, step: 1, unit: "" },
  { name: "contrast", label: "Contrast", group: "light", min: -100, max: 100, step: 1, unit: "" },
  { name: "brightness", label: "Brightness", group: "light", min: -100, max: 100, step: 1, unit: "" },
  { name: "blackPoint", label: "Black point", group: "light", min: -100, max: 100, step: 1, unit: "" },
  { name: "whitePoint", label: "White point", group: "light", min: -100, max: 100, step: 1, unit: "" },
  { name: "saturation", label: "Saturation", group: "colour", min: -100, max: 100, step: 1, unit: "" },
  { name: "temperature", label: "Temperature", group: "colour", min: -100, max: 100, step: 1, unit: "" },
  { name: "tint", label: "Tint", group: "colour", min: -100, max: 100, step: 1, unit: "" },
  { name: "vibrance", label: "Vibrance (saturates muted colours more, spares skin)", group: "colour", min: -100, max: 100, step: 1, unit: "" },
  { name: "shadowTintHue", label: "Shadow tint hue (only with its amount)", group: "colour", min: 0, max: 360, step: 1, unit: "degrees" },
  { name: "shadowTintAmount", label: "Shadow tint amount", group: "colour", min: 0, max: 100, step: 1, unit: "" },
  { name: "highlightTintHue", label: "Highlight tint hue (only with its amount)", group: "colour", min: 0, max: 360, step: 1, unit: "degrees" },
  { name: "highlightTintAmount", label: "Highlight tint amount", group: "colour", min: 0, max: 100, step: 1, unit: "" },
  { name: "splitToningBalance", label: "Split toning balance (positive gives the highlights more)", group: "colour", min: -100, max: 100, step: 1, unit: "" },
  { name: "sharpness", label: "Sharpness (fine detail)", group: "detail", min: 0, max: 100, step: 1, unit: "" },
  { name: "definition", label: "Definition (local contrast at a larger scale)", group: "detail", min: 0, max: 100, step: 1, unit: "" },
  { name: "noiseReduction", label: "Noise reduction (smooths small variations, keeps edges)", group: "detail", min: 0, max: 100, step: 1, unit: "" },
  { name: "vignette", label: "Vignette (negative darkens the edges, positive lightens them)", group: "effects", min: -100, max: 100, step: 1, unit: "" },
  {
    name: "vignetteMidpoint",
    label: "Vignette midpoint (lower starts nearer the centre; only with vignette)",
    group: "effects",
    min: -100,
    max: 100,
    step: 1,
    unit: "",
  },
  {
    name: "vignetteRoundness",
    label: "Vignette roundness (higher is a circle, lower a rounded rectangle; only with vignette)",
    group: "effects",
    min: -100,
    max: 100,
    step: 1,
    unit: "",
  },
  { name: "tiltShift", label: "Tilt-shift (blur outside a sharp band)", group: "effects", min: 0, max: 100, step: 1, unit: "" },
  {
    name: "tiltShiftPosition",
    label: "Tilt-shift band position (negative is higher; only with tilt-shift)",
    group: "effects",
    min: -100,
    max: 100,
    step: 1,
    unit: "",
  },
  { name: "tiltShiftWidth", label: "Tilt-shift band width (only with tilt-shift)", group: "effects", min: -100, max: 100, step: 1, unit: "" },
  { name: "tiltShiftAngle", label: "Tilt-shift band angle, clockwise (only with tilt-shift)", group: "effects", min: -90, max: 90, step: 1, unit: "degrees" },
  { name: "fade", label: "Fade (lifts the blacks and softens the whites)", group: "effects", min: 0, max: 100, step: 1, unit: "" },
  { name: "grain", label: "Grain", group: "effects", min: 0, max: 100, step: 1, unit: "" },
] as const;

export type AdjustmentName = (typeof ADJUSTMENT_SPECS)[number]["name"];

export type Adjustments = Record<AdjustmentName, number>;

export const ADJUSTMENT_NAMES: readonly AdjustmentName[] = ADJUSTMENT_SPECS.map((spec) => spec.name);

export const NEUTRAL_ADJUSTMENTS: Adjustments = {
  exposure: 0,
  brilliance: 0,
  highlights: 0,
  shadows: 0,
  contrast: 0,
  brightness: 0,
  blackPoint: 0,
  whitePoint: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  vibrance: 0,
  shadowTintHue: 0,
  shadowTintAmount: 0,
  highlightTintHue: 0,
  highlightTintAmount: 0,
  splitToningBalance: 0,
  sharpness: 0,
  definition: 0,
  noiseReduction: 0,
  vignette: 0,
  vignetteMidpoint: 0,
  vignetteRoundness: 0,
  tiltShift: 0,
  tiltShiftPosition: 0,
  tiltShiftWidth: 0,
  tiltShiftAngle: 0,
  fade: 0,
  grain: 0,
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Any input to a full, in-range set: a missing or non-finite value is neutral, an out-of-range one
 *  is clamped, and a key that is not an adjustment is dropped. */
export function normalizeAdjustments(raw: unknown): Adjustments {
  const source = isRecord(raw) ? raw : {};
  return ADJUSTMENT_SPECS.reduce<Adjustments>(
    (normalized, spec) => {
      const value = source[spec.name];
      const usable = typeof value === "number" && Number.isFinite(value);
      return { ...normalized, [spec.name]: usable ? clamp(value, spec.min, spec.max) : NEUTRAL_ADJUSTMENTS[spec.name] };
    },
    { ...NEUTRAL_ADJUSTMENTS },
  );
}

export const isNeutral = (adjustments: Adjustments): boolean => ADJUSTMENT_NAMES.every((name) => adjustments[name] === 0);

/** A slider's value as the card shows it: exposure to two places, angles with a degree sign. */
export function formatAdjustment(name: AdjustmentName, value: number): string {
  if (name === "exposure") return value.toFixed(2);
  return ADJUSTMENT_SPECS.find((spec) => spec.name === name)?.unit === "degrees" ? `${value}°` : String(value);
}
