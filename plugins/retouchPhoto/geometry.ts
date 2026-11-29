import { isRecord } from "../../common/isRecord";

export const GEOMETRY_SPECS = [{ name: "straighten", label: "Straighten", min: -45, max: 45, step: 0.1, unit: "degrees" }] as const;

export type GeometryName = (typeof GEOMETRY_SPECS)[number]["name"];

export type Geometry = Record<GeometryName, number>;

export const NEUTRAL_GEOMETRY: Geometry = { straighten: 0 };

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const isUsableNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Any input to a full, in-range set, by the same rules as `normalizeAdjustments`. */
export function normalizeGeometry(raw: unknown): Geometry {
  const source = isRecord(raw) ? raw : {};
  return GEOMETRY_SPECS.reduce<Geometry>(
    (normalized, spec) => {
      const value = source[spec.name];
      return { ...normalized, [spec.name]: isUsableNumber(value) ? clamp(value, spec.min, spec.max) : NEUTRAL_GEOMETRY[spec.name] };
    },
    { ...NEUTRAL_GEOMETRY },
  );
}

/** A value may be absent (a card saved before it existed reads it as neutral), never malformed. */
export const isGeometryShape = (value: unknown): boolean =>
  isRecord(value) &&
  GEOMETRY_SPECS.every((spec) => {
    const raw = value[spec.name];
    return raw === undefined || (isUsableNumber(raw) && raw >= spec.min && raw <= spec.max);
  });

const DEGREES_PER_HALF_TURN = 180;

export const toRadians = (degrees: number): number => (degrees * Math.PI) / DEGREES_PER_HALF_TURN;

/** How much a `width` x `height` photo turned by `degrees` must be enlarged so it still covers its own
 *  frame: the smallest scale that leaves no blank corner, keeping the frame's size and aspect ratio. */
export function coverScale(width: number, height: number, degrees: number): number {
  const radians = toRadians(Math.abs(degrees));
  const elongation = Math.max(width / height, height / width);
  return Math.cos(radians) + Math.sin(radians) * elongation;
}
