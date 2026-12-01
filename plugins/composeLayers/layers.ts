import { isRecord } from "../../common/isRecord.js";
import { normalizeColour } from "./colour.js";
import { isFullFrame, normalizeCrop, type CropRect } from "../retouchPhoto/crop.js";
import { checkImagePath } from "../retouchPhoto/imagePath.js";
import { maskAdjustments } from "../retouchPhoto/masks.js";
import type { Adjustments } from "../retouchPhoto/adjustments.js";

// A composition's layers as data. Every layer has a box in canvas pixels and turns about its centre;
// each kind adds its own fields. Normalising clamps what is out of range and fills what is missing,
// so the card and the export only ever see a complete layer.

export const LAYER_KINDS = ["image", "text", "shape", "fill"] as const;
export type LayerKind = (typeof LAYER_KINDS)[number];
export const IMAGE_FITS = ["cover", "contain", "stretch"] as const;
export const FONT_FAMILIES = ["sans-serif", "serif", "monospace"] as const;
export const TEXT_ALIGNS = ["left", "center", "right"] as const;
export const SHAPES = ["rectangle", "ellipse", "line"] as const;
export const GRADIENTS = ["linear", "radial"] as const;
/** How a layer mixes with what is under it: the 2D canvas's own modes, `normal` being plain painting over. */
export const BLEND_MODES = [
  "normal",
  "multiply",
  "screen",
  "overlay",
  "darken",
  "lighten",
  "color-dodge",
  "color-burn",
  "hard-light",
  "soft-light",
  "difference",
  "exclusion",
  "hue",
  "saturation",
  "color",
  "luminosity",
] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

/** The largest a box may reach on either side, and how far off the canvas it may start. */
export const MAX_BOX_PX = 8192;
export const MAX_NAME_LENGTH = 40;
export const MAX_TEXT_LENGTH = 2000;
export const MAX_FONT_SIZE_PX = 1000;
export const MAX_STROKE_PX = 500;
export const FULL_OPACITY = 100;
const WEIGHT_STEP = 100;
export const MIN_WEIGHT = 100;
export const MAX_WEIGHT = 900;
const DEFAULT_WEIGHT = 400;
export const DEFAULT_FONT_SIZE_PX = 48;
export const DEFAULT_STROKE_PX = 4;
const HALF_TURN_DEGREES = 180;
const FULL_TURN_DEGREES = 360;
const BLACK = "#000000";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LayerBase extends Box {
  name: string;
  /** Degrees clockwise about the box's centre, in (-180, 180]. */
  rotation: number;
  /** 0..100 percent. */
  opacity: number;
  visible: boolean;
  /** Held still on the card: no handles, not picked on the picture. Written only when true. */
  locked?: true;
  /** Written only when not `normal`. */
  blend?: Exclude<BlendMode, "normal">;
}

export interface ImageLayer extends LayerBase {
  kind: "image";
  path: string;
  fit: (typeof IMAGE_FITS)[number];
  /** The part of the photo drawn, as fractions of it; absent for the whole photo. */
  crop?: CropRect;
  /** retouchPhoto's light and colour adjustments for this photo; absent when there are none. */
  adjustments?: Partial<Adjustments>;
}

export interface TextLayer extends LayerBase {
  kind: "text";
  text: string;
  font: (typeof FONT_FAMILIES)[number];
  size: number;
  weight: number;
  colour: string;
  align: (typeof TEXT_ALIGNS)[number];
}

export interface ShapeLayer extends LayerBase {
  kind: "shape";
  shape: (typeof SHAPES)[number];
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  cornerRadius: number;
}

export interface Gradient {
  kind: (typeof GRADIENTS)[number];
  /** linear: the colour at the start; radial: at the centre. */
  from: string;
  /** linear: the colour at the end; radial: at the edge. */
  to: string;
  /** linear only: the direction, degrees clockwise from left-to-right. */
  angle: number;
}

export interface FillLayer extends LayerBase {
  kind: "fill";
  colour: string;
  gradient?: Gradient;
}

export type Layer = ImageLayer | TextLayer | ShapeLayer | FillLayer;

export type LayerRead = { ok: true; layer: Layer } | { ok: false; problem: string };

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** A finite number clamped into range, or the fallback. */
const numberIn = (raw: unknown, min: number, max: number, fallback: number): number =>
  typeof raw === "number" && Number.isFinite(raw) ? clamp(raw, min, max) : fallback;

const oneOf = <T extends string>(choices: readonly T[], raw: unknown, fallback: T): T => choices.find((choice) => choice === raw) ?? fallback;

/** Any angle as the same turn in (-180, 180]. */
export function normalizeRotation(raw: unknown): number {
  const degrees = numberIn(raw, -Number.MAX_VALUE, Number.MAX_VALUE, 0);
  const turned = ((((degrees + HALF_TURN_DEGREES) % FULL_TURN_DEGREES) + FULL_TURN_DEGREES) % FULL_TURN_DEGREES) - HALF_TURN_DEGREES;
  return turned === -HALF_TURN_DEGREES ? HALF_TURN_DEGREES : turned;
}

function normalizeBox(raw: Record<string, unknown>, canvas: { width: number; height: number }): Box {
  return {
    x: numberIn(raw.x, -MAX_BOX_PX, MAX_BOX_PX, 0),
    y: numberIn(raw.y, -MAX_BOX_PX, MAX_BOX_PX, 0),
    width: numberIn(raw.width, 1, MAX_BOX_PX, canvas.width),
    height: numberIn(raw.height, 1, MAX_BOX_PX, canvas.height),
  };
}

function normalizeName(raw: unknown, kind: LayerKind): string {
  const name = typeof raw === "string" ? raw.trim().slice(0, MAX_NAME_LENGTH) : "";
  return name || kind;
}

function blendOf(raw: unknown): { blend?: Exclude<BlendMode, "normal"> } {
  const blend = BLEND_MODES.find((mode) => mode === raw);
  return blend === undefined || blend === "normal" ? {} : { blend };
}

function normalizeBase(raw: Record<string, unknown>, kind: LayerKind, canvas: { width: number; height: number }): LayerBase {
  return {
    name: normalizeName(raw.name, kind),
    ...normalizeBox(raw, canvas),
    rotation: normalizeRotation(raw.rotation),
    opacity: numberIn(raw.opacity, 0, FULL_OPACITY, FULL_OPACITY),
    visible: raw.visible !== false,
    ...(raw.locked === true ? { locked: true } : {}),
    ...blendOf(raw.blend),
  };
}

function readImage(raw: Record<string, unknown>, base: LayerBase): LayerRead {
  const path = checkImagePath(raw.path, "path");
  if (!path.ok) return { ok: false, problem: path.message };
  const crop = raw.crop === undefined ? null : normalizeCrop(raw.crop);
  const adjustments = maskAdjustments(raw.adjustments);
  const layer: ImageLayer = {
    kind: "image",
    ...base,
    path: path.imagePath,
    fit: oneOf(IMAGE_FITS, raw.fit, "cover"),
    ...(crop && !isFullFrame(crop) ? { crop } : {}),
    ...(Object.keys(adjustments).length > 0 ? { adjustments } : {}),
  };
  return { ok: true, layer };
}

function readText(raw: Record<string, unknown>, base: LayerBase): LayerRead {
  const text = typeof raw.text === "string" ? raw.text.slice(0, MAX_TEXT_LENGTH) : "";
  const weight = Math.round(numberIn(raw.weight, MIN_WEIGHT, MAX_WEIGHT, DEFAULT_WEIGHT) / WEIGHT_STEP) * WEIGHT_STEP;
  const layer: TextLayer = {
    kind: "text",
    ...base,
    text,
    font: oneOf(FONT_FAMILIES, raw.font, "sans-serif"),
    size: numberIn(raw.size, 1, MAX_FONT_SIZE_PX, DEFAULT_FONT_SIZE_PX),
    weight,
    colour: normalizeColour(raw.colour) ?? BLACK,
    align: oneOf(TEXT_ALIGNS, raw.align, "left"),
  };
  return { ok: true, layer };
}

function readShape(raw: Record<string, unknown>, base: LayerBase): LayerRead {
  const shape = oneOf(SHAPES, raw.shape, "rectangle");
  const fill = shape === "line" ? null : normalizeColour(raw.fill);
  const stroke = normalizeColour(raw.stroke);
  const layer: ShapeLayer = {
    kind: "shape",
    ...base,
    shape,
    fill,
    // A line has nothing to fill, and a shape with neither fill nor stroke would draw nothing: stroke it in black.
    stroke: stroke ?? (fill === null ? BLACK : null),
    strokeWidth: numberIn(raw.strokeWidth, 0, MAX_STROKE_PX, DEFAULT_STROKE_PX),
    cornerRadius: shape === "rectangle" ? numberIn(raw.cornerRadius, 0, MAX_BOX_PX, 0) : 0,
  };
  return { ok: true, layer };
}

function readGradient(raw: unknown): Gradient | undefined {
  if (!isRecord(raw)) return undefined;
  const from = normalizeColour(raw.from);
  const to = normalizeColour(raw.to);
  if (from === null || to === null) return undefined;
  const kind = oneOf(GRADIENTS, raw.kind, "linear");
  return { kind, from, to, angle: kind === "linear" ? normalizeRotation(raw.angle) : 0 };
}

function readFill(raw: Record<string, unknown>, base: LayerBase): LayerRead {
  const gradient = readGradient(raw.gradient);
  // With a gradient the solid colour is what it would fall back to; it is kept as its start colour so the data stays one shape.
  const colour = gradient?.from ?? normalizeColour(raw.colour) ?? BLACK;
  return { ok: true, layer: gradient ? { kind: "fill", ...base, colour, gradient } : { kind: "fill", ...base, colour } };
}

const READERS: Record<LayerKind, (raw: Record<string, unknown>, base: LayerBase) => LayerRead> = {
  image: readImage,
  text: readText,
  shape: readShape,
  fill: readFill,
};

/** One layer from untrusted input, or why it cannot be drawn. Its name is not yet unique: see the composition. */
export function readLayer(raw: unknown, canvas: { width: number; height: number }): LayerRead {
  if (!isRecord(raw)) return { ok: false, problem: "a layer must be an object" };
  const kind = LAYER_KINDS.find((candidate) => candidate === raw.kind);
  if (!kind) return { ok: false, problem: `unknown kind ${JSON.stringify(raw.kind)}` };
  return READERS[kind](raw, normalizeBase(raw, kind, canvas));
}
