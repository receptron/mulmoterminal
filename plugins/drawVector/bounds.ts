import type { Point, VectorObject } from "./objects.js";
import { polygonPoints, TEXT_LINE_HEIGHT } from "./svg.js";

// Where an object is: its box in its own coordinates, that box's corners on the drawing, and which
// top-level object is under a point. Selection and handles are built on these.

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const TO_RADIANS = Math.PI / 180;
// Text cannot be measured without a font, so its box is estimated: an average advance and the ascent
// as shares of the size. It only sizes the selection box; the text is drawn by the browser.
const AVERAGE_ADVANCE = 0.6;
const ASCENT = 0.8;
const DESCENT = 0.2;
/** Where the text starts relative to its anchor, as a share of its width. */
const ANCHOR_SHARE: Record<Extract<VectorObject, { kind: "text" }>["align"], number> = { start: 0, middle: -0.5, end: -1 };

const boundsOf = (points: readonly Point[]): Bounds | null =>
  points.length === 0
    ? null
    : {
        minX: Math.min(...points.map((point) => point.x)),
        minY: Math.min(...points.map((point) => point.y)),
        maxX: Math.max(...points.map((point) => point.x)),
        maxY: Math.max(...points.map((point) => point.y)),
      };

export const cornersOf = (bounds: Bounds): Point[] => [
  { x: bounds.minX, y: bounds.minY },
  { x: bounds.maxX, y: bounds.minY },
  { x: bounds.maxX, y: bounds.maxY },
  { x: bounds.minX, y: bounds.maxY },
];

/** A point in the object's own coordinates, placed on its parent: scaled, turned, then moved, as the SVG transform does. */
export function placed(object: Pick<VectorObject, "x" | "y" | "rotation" | "scaleX" | "scaleY">, point: Point): Point {
  const scaledX = point.x * object.scaleX;
  const scaledY = point.y * object.scaleY;
  const cos = Math.cos(object.rotation * TO_RADIANS);
  const sin = Math.sin(object.rotation * TO_RADIANS);
  return { x: object.x + scaledX * cos - scaledY * sin, y: object.y + scaledX * sin + scaledY * cos };
}

/** The inverse of `placed`: a point on the parent in the object's own coordinates. */
export function unplaced(object: Pick<VectorObject, "x" | "y" | "rotation" | "scaleX" | "scaleY">, point: Point): Point {
  const dx = point.x - object.x;
  const dy = point.y - object.y;
  const cos = Math.cos(-object.rotation * TO_RADIANS);
  const sin = Math.sin(-object.rotation * TO_RADIANS);
  return { x: (dx * cos - dy * sin) / object.scaleX, y: (dx * sin + dy * cos) / object.scaleY };
}

function textBounds(object: Extract<VectorObject, { kind: "text" }>): Bounds {
  const lines = object.text.split("\n");
  const width = Math.max(...lines.map((line) => Array.from(line).length)) * object.size * AVERAGE_ADVANCE;
  const left = width * ANCHOR_SHARE[object.align];
  return { minX: left, minY: -object.size * ASCENT, maxX: left + width, maxY: (lines.length - 1) * object.size * TEXT_LINE_HEIGHT + object.size * DESCENT };
}

/** The object's box in its own coordinates; null for one with nothing to draw (an empty path or group). */
export function localBounds(object: VectorObject): Bounds | null {
  switch (object.kind) {
    case "rect":
      return { minX: -object.width / 2, minY: -object.height / 2, maxX: object.width / 2, maxY: object.height / 2 };
    case "ellipse":
      return { minX: -object.rx, minY: -object.ry, maxX: object.rx, maxY: object.ry };
    case "line":
      return boundsOf([
        { x: object.x1, y: object.y1 },
        { x: object.x2, y: object.y2 },
      ]);
    case "polygon":
      return boundsOf(polygonPoints(object));
    case "text":
      return textBounds(object);
    case "path":
      // The points and their handles: the curve never leaves the hull of its control points.
      return boundsOf(
        object.points.flatMap((point) => [
          point,
          ...(point.in ? [{ x: point.x + point.in.x, y: point.y + point.in.y }] : []),
          ...(point.out ? [{ x: point.x + point.out.x, y: point.y + point.out.y }] : []),
        ]),
      );
    case "group":
      // Only what is drawn: a group whose children are all hidden shows nothing, and has nothing to select.
      return boundsOf(object.children.filter((child) => child.visible).flatMap((child) => placedCorners(child)));
  }
}

/** The corners of the object's box on its parent, after its transform; none when it has nothing to draw. */
export function placedCorners(object: VectorObject): Point[] {
  const bounds = localBounds(object);
  return bounds ? cornersOf(bounds).map((corner) => placed(object, corner)) : [];
}

/** Whether `point` (own coordinates) is in the box grown by `margin` on each side. */
const insideBounds = (bounds: Bounds, point: Point, margin: Point): boolean =>
  point.x >= bounds.minX - margin.x && point.x <= bounds.maxX + margin.x && point.y >= bounds.minY - margin.y && point.y <= bounds.maxY + margin.y;

/** The index of the topmost top-level object the user can pick at `point`: shown, not locked, its box under it.
 *  `tolerance` (drawing units) widens every box, so a thin line can still be picked. */
export function objectAt(objects: readonly VectorObject[], point: Point, tolerance = 0): number | null {
  const fromTop = [...objects].reverse().findIndex((object) => {
    const bounds = localBounds(object);
    const margin = { x: tolerance / object.scaleX, y: tolerance / object.scaleY };
    return object.visible && !object.locked && bounds !== null && insideBounds(bounds, unplaced(object, point), margin);
  });
  return fromTop === -1 ? null : objects.length - 1 - fromTop;
}
