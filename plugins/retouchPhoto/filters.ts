import { isRecord } from "../../common/isRecord.js";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS, type Adjustments } from "./adjustments.js";

/** A tone curve for one channel: (input, output) points on 0..1, both ascending, from (0, y) to (1, y). */
export type ChannelCurve = readonly (readonly [number, number])[];

export type ChannelCurves = readonly [ChannelCurve, ChannelCurve, ChannelCurve];

const STRAIGHT: ChannelCurve = [
  [0, 0],
  [1, 1],
];

interface FilterPreset {
  name: string;
  adjustments: Partial<Adjustments>;
  curves?: ChannelCurves;
}

/** Our own looks, each a bundle of the card's adjustments plus an optional per-channel curve. */
export const FILTER_PRESETS = [
  { name: "crisp", adjustments: { contrast: 18, saturation: 12, brilliance: 15, highlights: -10 } },
  { name: "warm", adjustments: { temperature: 35, tint: 5, saturation: 8, brightness: 8 } },
  { name: "cool", adjustments: { temperature: -30, saturation: -5, contrast: 6 } },
  { name: "soft", adjustments: { contrast: -18, highlights: -15, shadows: 15, blackPoint: -20 } },
  {
    name: "faded",
    adjustments: { contrast: -12, blackPoint: -45, saturation: -20 },
    curves: [
      STRAIGHT,
      STRAIGHT,
      [
        [0, 0.08],
        [1, 1],
      ],
    ],
  },
  {
    name: "sunset",
    adjustments: { temperature: 50, tint: 15, contrast: 10, shadows: 10 },
    curves: [
      [
        [0, 0],
        [0.5, 0.56],
        [1, 1],
      ],
      STRAIGHT,
      [
        [0, 0],
        [0.5, 0.46],
        [1, 1],
      ],
    ],
  },
  {
    name: "film",
    adjustments: { contrast: 12, saturation: -10, blackPoint: -25 },
    curves: [
      [
        [0, 0],
        [0.25, 0.22],
        [0.75, 0.8],
        [1, 1],
      ],
      STRAIGHT,
      [
        [0, 0.06],
        [0.25, 0.28],
        [0.75, 0.72],
        [1, 0.96],
      ],
    ],
  },
  { name: "blackAndWhite", adjustments: { saturation: -100, contrast: 10 } },
  { name: "stark", adjustments: { saturation: -100, contrast: 40, blackPoint: 25, brilliance: -20 } },
] as const satisfies readonly FilterPreset[];

export type FilterName = (typeof FILTER_PRESETS)[number]["name"];

export const FILTER_NAMES: readonly FilterName[] = FILTER_PRESETS.map((preset) => preset.name);

/** A filter as the card keeps it: which look, and how strongly (0..100 percent). */
export interface Filter {
  name: FilterName;
  intensity: number;
}

export const FULL_INTENSITY = 100;

const isFilterName = (value: unknown): value is FilterName => FILTER_NAMES.some((name) => name === value);

const isUsableNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** Any input to a filter or none: an unknown name is none, a missing or unusable intensity is full. */
export function normalizeFilter(raw: unknown): Filter | null {
  if (!isRecord(raw) || !isFilterName(raw.name)) return null;
  return { name: raw.name, intensity: isUsableNumber(raw.intensity) ? clamp(raw.intensity, 0, FULL_INTENSITY) : FULL_INTENSITY };
}

/** Exactly what `normalizeFilter` produces for a real filter. */
export const isFilterShape = (value: unknown): value is Filter =>
  isRecord(value) && isFilterName(value.name) && isUsableNumber(value.intensity) && value.intensity >= 0 && value.intensity <= FULL_INTENSITY;

function presetOf(name: FilterName): FilterPreset {
  return FILTER_PRESETS.find((preset) => preset.name === name) ?? FILTER_PRESETS[0];
}

/** The adjustments the picture gets: the user's, plus the filter's scaled by its intensity, each held to its range. */
export function filteredAdjustments(adjustments: Adjustments, filter: Filter | null): Adjustments {
  if (!filter) return adjustments;
  const preset: Partial<Adjustments> = presetOf(filter.name).adjustments;
  const share = filter.intensity / FULL_INTENSITY;
  return ADJUSTMENT_SPECS.reduce<Adjustments>(
    (sum, spec) => ({ ...sum, [spec.name]: clamp(adjustments[spec.name] + (preset[spec.name] ?? 0) * share, spec.min, spec.max) }),
    { ...NEUTRAL_ADJUSTMENTS },
  );
}

/** The filter's curves at its intensity, or null when it has none or is off. */
export function filterCurves(filter: Filter | null): { curves: ChannelCurves; share: number } | null {
  if (!filter || filter.intensity === 0) return null;
  const { curves } = presetOf(filter.name);
  return curves ? { curves, share: filter.intensity / FULL_INTENSITY } : null;
}

/** A curve's output at `value` (0..1), by straight lines between its points. */
export function curveAt(curve: ChannelCurve, value: number): number {
  const clamped = clamp(value, 0, 1);
  const upper = curve.findIndex(([input]) => input >= clamped);
  if (upper <= 0) return curve[0]?.[1] ?? clamped;
  const [x0, y0] = curve[upper - 1] ?? [0, 0];
  const [x1, y1] = curve[upper] ?? [1, 1];
  return x1 === x0 ? y1 : y0 + ((clamped - x0) / (x1 - x0)) * (y1 - y0);
}
