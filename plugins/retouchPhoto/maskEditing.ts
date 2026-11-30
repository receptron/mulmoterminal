import { brushAlpha, brushShape, MAX_MASKS, normalizeShape, type LinearShape, type Mask, type MaskShape, type RadialShape } from "./masks.js";
import { brushGrid, emptyAlpha, invertAlpha } from "./brush.js";

const DEGREES_PER_HALF_TURN = 180;

/** A gradient's two ends, or an ellipse's centre, the end of its width axis (which also turns it) and of its height axis. */
export type MaskHandle = "start" | "end" | "centre" | "radiusX" | "radiusY";

export interface HandlePoint {
  handle: MaskHandle;
  x: number;
  y: number;
}

const DEFAULT_LINEAR: LinearShape = { kind: "linear", x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 };
const DEFAULT_RADIAL: RadialShape = { kind: "radial", cx: 0.5, cy: 0.5, rx: 0.25, ry: 0.25, angle: 0, feather: 50, invert: false };
const DEFAULT_NAMES: Record<MaskShape["kind"], string> = { linear: "gradient", radial: "ellipse", brush: "brush" };

const radiansOf = (degrees: number): number => (degrees * Math.PI) / DEGREES_PER_HALF_TURN;

/** Where each handle of `shape` sits, in fractions of a frame `aspect` (width / height) wide. May lie outside the frame. */
export function maskHandles(shape: MaskShape, aspect: number): HandlePoint[] {
  // A brush is painted, not dragged.
  if (shape.kind === "brush") return [];
  if (shape.kind === "linear") {
    return [
      { handle: "start", x: shape.x1, y: shape.y1 },
      { handle: "end", x: shape.x2, y: shape.y2 },
    ];
  }
  const cos = Math.cos(radiansOf(shape.angle));
  const sin = Math.sin(radiansOf(shape.angle));
  // rx is a share of the width and ry of the height, so each axis is turned in pixels and brought back to fractions.
  return [
    { handle: "centre", x: shape.cx, y: shape.cy },
    { handle: "radiusX", x: shape.cx + shape.rx * cos, y: shape.cy + shape.rx * sin * aspect },
    { handle: "radiusY", x: shape.cx - (shape.ry * sin) / aspect, y: shape.cy + shape.ry * cos },
  ];
}

function dragRadial(shape: RadialShape, handle: MaskHandle, x: number, y: number, aspect: number): RadialShape {
  if (handle === "centre") return { ...shape, cx: x, cy: y };
  // The point's offset from the centre in frame heights, so both axes are in the same unit.
  const across = (x - shape.cx) * aspect;
  const down = y - shape.cy;
  if (handle === "radiusX") {
    return { ...shape, rx: Math.hypot(across, down) / aspect, angle: (Math.atan2(down, across) * DEGREES_PER_HALF_TURN) / Math.PI };
  }
  if (handle !== "radiusY") return shape;
  const radians = radiansOf(shape.angle);
  return { ...shape, ry: Math.abs(-across * Math.sin(radians) + down * Math.cos(radians)) };
}

function dragLinear(shape: LinearShape, handle: MaskHandle, x: number, y: number): LinearShape {
  if (handle === "start") return { ...shape, x1: x, y1: y };
  if (handle === "end") return { ...shape, x2: x, y2: y };
  return shape;
}

/** `shape` with `handle` moved to (x, y) in fractions of a frame `aspect` wide, held to the frame and the shape's ranges. */
export function dragMaskHandle(shape: MaskShape, handle: MaskHandle, x: number, y: number, aspect: number): MaskShape {
  if (shape.kind === "brush") return shape;
  const moved = shape.kind === "linear" ? dragLinear(shape, handle, x, y) : dragRadial(shape, handle, x, y, aspect);
  return normalizeShape(moved) ?? shape;
}

/** The other part of the photo: an ellipse turns inside out, a gradient runs the other way, a painting is its negative. */
export function invertShape(shape: MaskShape): MaskShape {
  if (shape.kind === "radial") return { ...shape, invert: !shape.invert };
  if (shape.kind === "brush") {
    const map = brushAlpha(shape);
    return map ? brushShape(invertAlpha(map)) : shape;
  }
  return { kind: "linear", x1: shape.x2, y1: shape.y2, x2: shape.x1, y2: shape.y1 };
}

function defaultShape(kind: MaskShape["kind"], aspect: number): MaskShape {
  if (kind === "linear") return { ...DEFAULT_LINEAR };
  if (kind === "radial") return { ...DEFAULT_RADIAL };
  const { columns, rows } = brushGrid(aspect);
  return brushShape(emptyAlpha(columns, rows));
}

/** A new mask of `kind` with nothing adjusted yet, named by its kind and the first number not taken; null at the limit.
 *  A brush starts unpainted, its grid shaped to a frame `aspect` (width / height) wide. */
export function newMask(kind: MaskShape["kind"], masks: readonly Mask[], aspect = 1): Mask | null {
  if (masks.length >= MAX_MASKS) return null;
  const taken = new Set(masks.map((mask) => mask.name));
  const number = Array.from({ length: MAX_MASKS + 1 }, (_unused, index) => index + 1).find((candidate) => !taken.has(`${DEFAULT_NAMES[kind]} ${candidate}`));
  return { name: `${DEFAULT_NAMES[kind]} ${number ?? masks.length + 1}`, shape: defaultShape(kind, aspect), adjustments: {} };
}
