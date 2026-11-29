import { isRecord } from "../../common/isRecord";

export const ADJUSTMENT_SPECS = [
  { name: "exposure", label: "Exposure", min: -3, max: 3, step: 0.05, unit: "EV" },
  { name: "contrast", label: "Contrast", min: -100, max: 100, step: 1, unit: "" },
  { name: "highlights", label: "Highlights", min: -100, max: 100, step: 1, unit: "" },
  { name: "shadows", label: "Shadows", min: -100, max: 100, step: 1, unit: "" },
  { name: "temperature", label: "Temperature", min: -100, max: 100, step: 1, unit: "" },
  { name: "tint", label: "Tint", min: -100, max: 100, step: 1, unit: "" },
  { name: "saturation", label: "Saturation", min: -100, max: 100, step: 1, unit: "" },
] as const;

export type AdjustmentName = (typeof ADJUSTMENT_SPECS)[number]["name"];

export type Adjustments = Record<AdjustmentName, number>;

export const ADJUSTMENT_NAMES: readonly AdjustmentName[] = ADJUSTMENT_SPECS.map((spec) => spec.name);

export const NEUTRAL_ADJUSTMENTS: Adjustments = {
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  temperature: 0,
  tint: 0,
  saturation: 0,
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
