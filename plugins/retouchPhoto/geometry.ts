import { isRecord } from "../../common/isRecord.js";
import { FULL_FRAME, isCropShape, isFullFrame, normalizeCrop, type CropRect } from "./crop.js";

/** The geometry the card has a slider for. */
export const GEOMETRY_SPECS = [
  { name: "straighten", label: "Straighten", min: -45, max: 45, step: 0.1, unit: "degrees" },
  { name: "perspectiveVertical", label: "Vertical perspective (positive widens the top, for verticals that lean in)", min: -100, max: 100, step: 1, unit: "" },
  { name: "perspectiveHorizontal", label: "Horizontal perspective (positive widens the left side)", min: -100, max: 100, step: 1, unit: "" },
] as const;

export type GeometryName = (typeof GEOMETRY_SPECS)[number]["name"];

export const QUARTER_TURNS = [0, 90, 180, 270] as const;

export type QuarterTurn = (typeof QUARTER_TURNS)[number];

/** Applied in this order: `rotate` clockwise, then the perspective, then `straighten`, then the flips, then `crop`, each to the photo as it then looks. */
export type Geometry = Record<GeometryName, number> & { rotate: QuarterTurn; flipHorizontal: boolean; flipVertical: boolean; crop: CropRect };

export const NEUTRAL_GEOMETRY: Geometry = {
  straighten: 0,
  perspectiveVertical: 0,
  perspectiveHorizontal: 0,
  rotate: 0,
  flipHorizontal: false,
  flipVertical: false,
  crop: FULL_FRAME,
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const isUsableNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const DEGREES_PER_TURN = 360;
export const DEGREES_PER_QUARTER = 90;
export const LAST_QUARTER_TURN: QuarterTurn = 270;

const isQuarterTurn = (value: unknown): value is QuarterTurn => QUARTER_TURNS.some((turn) => turn === value);

/** Any number of degrees to the nearest quarter turn in 0..270, so -90 is 270 and 360 is 0. */
export function toQuarterTurn(degrees: number): QuarterTurn {
  const wrapped = (((Math.round(degrees / DEGREES_PER_QUARTER) * DEGREES_PER_QUARTER) % DEGREES_PER_TURN) + DEGREES_PER_TURN) % DEGREES_PER_TURN;
  return QUARTER_TURNS.find((turn) => turn === wrapped) ?? 0;
}

function normalizeSliders(source: Record<string, unknown>): Record<GeometryName, number> {
  return GEOMETRY_SPECS.reduce<Record<GeometryName, number>>(
    (normalized, spec) => {
      const value = source[spec.name];
      return { ...normalized, [spec.name]: isUsableNumber(value) ? clamp(value, spec.min, spec.max) : NEUTRAL_GEOMETRY[spec.name] };
    },
    { straighten: 0, perspectiveVertical: 0, perspectiveHorizontal: 0 },
  );
}

/** Any input to a full set, by the same rules as `normalizeAdjustments`; a flip that is not `true` is off. */
export function normalizeGeometry(raw: unknown): Geometry {
  const source = isRecord(raw) ? raw : {};
  return {
    ...normalizeSliders(source),
    rotate: isUsableNumber(source.rotate) ? toQuarterTurn(source.rotate) : 0,
    flipHorizontal: source.flipHorizontal === true,
    flipVertical: source.flipVertical === true,
    crop: normalizeCrop(source.crop),
  };
}

const absentOrBoolean = (value: unknown): boolean => value === undefined || typeof value === "boolean";

/** A value may be absent (a card saved before it existed reads it as neutral), never malformed. */
export const isGeometryShape = (value: unknown): boolean =>
  isRecord(value) &&
  GEOMETRY_SPECS.every((spec) => {
    const raw = value[spec.name];
    return raw === undefined || (isUsableNumber(raw) && raw >= spec.min && raw <= spec.max);
  }) &&
  (value.rotate === undefined || isQuarterTurn(value.rotate)) &&
  absentOrBoolean(value.flipHorizontal) &&
  absentOrBoolean(value.flipVertical) &&
  (value.crop === undefined || isCropShape(value.crop));

/** The photo's size once turned by `rotate`: a quarter turn either way swaps width and height. */
export function orientedSize(width: number, height: number, rotate: QuarterTurn): { width: number; height: number } {
  return rotate % (2 * DEGREES_PER_QUARTER) === 0 ? { width, height } : { width: height, height: width };
}

export const isUntransformed = (geometry: Geometry): boolean =>
  geometry.straighten === 0 &&
  geometry.perspectiveVertical === 0 &&
  geometry.perspectiveHorizontal === 0 &&
  geometry.rotate === 0 &&
  !geometry.flipHorizontal &&
  !geometry.flipVertical &&
  isFullFrame(geometry.crop);

const DEGREES_PER_HALF_TURN = 180;

export const toRadians = (degrees: number): number => (degrees * Math.PI) / DEGREES_PER_HALF_TURN;

/** How much a `width` x `height` photo turned by `degrees` must be enlarged so it still covers its own
 *  frame: the smallest scale that leaves no blank corner, keeping the frame's size and aspect ratio. */
export function coverScale(width: number, height: number, degrees: number): number {
  const radians = toRadians(Math.abs(degrees));
  const elongation = Math.max(width / height, height / width);
  return Math.cos(radians) + Math.sin(radians) * elongation;
}

/** A single flip mirrors the picture, reversing which way a turn looks; two flips are a half turn and do not. */
export const isMirrored = (geometry: Geometry): boolean => geometry.flipHorizontal !== geometry.flipVertical;

/** A stored turn as seen on screen, and back (it is its own inverse). */
export const onScreen = (geometry: Geometry, degrees: number): number => (isMirrored(geometry) ? -degrees : degrees) + 0;

/** The quarter turn that turns the picture one quarter clockwise (1) or anticlockwise (-1) as seen on screen. */
export const turnedOnScreen = (geometry: Geometry, direction: 1 | -1): QuarterTurn =>
  toQuarterTurn(geometry.rotate + onScreen(geometry, direction * DEGREES_PER_QUARTER));

/** Whether a slider's stored value reads the other way on screen: straightening under a single flip, and each
 *  perspective under the flip across its own axis (the flips come after both). */
function sliderMirrored(geometry: Geometry, name: GeometryName): boolean {
  if (name === "perspectiveVertical") return geometry.flipVertical;
  if (name === "perspectiveHorizontal") return geometry.flipHorizontal;
  return isMirrored(geometry);
}

/** A slider's stored value as seen on screen, and back (it is its own inverse). */
export const sliderOnScreen = (geometry: Geometry, name: GeometryName, value: number): number => (sliderMirrored(geometry, name) ? -value : value) + 0;
