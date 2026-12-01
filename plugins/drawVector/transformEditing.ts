import { normalizeRotation } from "../composeLayers/layers.js";
import { readDrawing, type Drawing } from "./drawing.js";
import { MAX_SCALE, type Point, type VectorObject } from "./objects.js";
import { cornersOf, localBounds } from "./bounds.js";

// The card's edits to a top-level object's transform, and the document they make. A drag starts from the
// object as it was when the drag began, so the result depends only on where the pointer is now.

export type Transform = Pick<VectorObject, "x" | "y" | "rotation" | "scaleX" | "scaleY">;
export const CORNER_HANDLES = ["nw", "ne", "se", "sw"] as const;
export type CornerHandle = (typeof CORNER_HANDLES)[number];
export type TransformHandle = "move" | CornerHandle | "rotate";

const TO_RADIANS = Math.PI / 180;
const TO_DEGREES = 180 / Math.PI;
export const SNAP_DEGREES = 15;
const MIN_SCALE = 0.01;
const CORNER_INDEX: Record<CornerHandle, number> = { nw: 0, ne: 1, se: 2, sw: 3 };

const clampScale = (scale: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

/** The pointer's offset from the object's origin, turned back into the object's own (unscaled) axes. */
function unturned(start: Transform, pointer: Point): Point {
  const dx = pointer.x - start.x;
  const dy = pointer.y - start.y;
  const cos = Math.cos(-start.rotation * TO_RADIANS);
  const sin = Math.sin(-start.rotation * TO_RADIANS);
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

/** The scale on one axis that puts the corner's coordinate `corner` under the pointer's `reach`; unchanged on an axis
 *  the corner does not reach along (a box edge on the origin). Never flips: the scale stays positive. */
const axisScale = (reach: number, corner: number, current: number): number => (corner === 0 ? current : clampScale(reach / corner));

/** Scaled about the object's own origin so the corner follows the pointer; `constrain` keeps the proportions,
 *  following the axis that changed most. */
function scaleTo(start: Transform, object: VectorObject, corner: CornerHandle, pointer: Point, constrain: boolean): Transform {
  const bounds = localBounds(object);
  const local = bounds ? cornersOf(bounds)[CORNER_INDEX[corner]] : undefined;
  if (!local) return start;
  const reach = unturned(start, pointer);
  const scaleX = axisScale(reach.x, local.x, start.scaleX);
  const scaleY = axisScale(reach.y, local.y, start.scaleY);
  if (!constrain) return { ...start, scaleX, scaleY };
  const ratioX = scaleX / start.scaleX;
  const ratioY = scaleY / start.scaleY;
  const wanted = Math.abs(Math.log(ratioX)) >= Math.abs(Math.log(ratioY)) ? ratioX : ratioY;
  // Held where neither axis passes its limit, so the proportions survive the clamp.
  const ratio = Math.min(MAX_SCALE / start.scaleX, MAX_SCALE / start.scaleY, Math.max(MIN_SCALE / start.scaleX, MIN_SCALE / start.scaleY, wanted));
  return { ...start, scaleX: start.scaleX * ratio, scaleY: start.scaleY * ratio };
}

const angleFrom = (origin: Point, point: Point): number => Math.atan2(point.y - origin.y, point.x - origin.x) * TO_DEGREES;

/** Turned about the object's point by as much as the pointer has swung round it since the press: the handle need not
 *  sit straight above the point (text starting at its point, a path drawn to one side), and a press alone turns
 *  nothing. On the point itself there is no direction, and the turn is kept. */
function rotateTo(start: Transform, from: Point, pointer: Point, snap: boolean): Transform {
  const atOrigin = (point: Point) => point.x === start.x && point.y === start.y;
  if (atOrigin(pointer) || atOrigin(from)) return start;
  const degrees = start.rotation + angleFrom(start, pointer) - angleFrom(start, from);
  return { ...start, rotation: normalizeRotation(snap ? Math.round(degrees / SNAP_DEGREES) * SNAP_DEGREES : degrees) };
}

/** The object's transform after `handle` was dragged from `from` to `to` (drawing units); Shift is `constrain`. */
export function dragTransform(object: VectorObject, handle: TransformHandle, from: Point, to: Point, constrain: boolean): Transform {
  const start: Transform = { x: object.x, y: object.y, rotation: object.rotation, scaleX: object.scaleX, scaleY: object.scaleY };
  if (handle === "move") return { ...start, x: start.x + to.x - from.x, y: start.y + to.y - from.y };
  if (handle === "rotate") return rotateTo(start, from, to, constrain);
  return scaleTo(start, object, handle, to, constrain);
}

/** The document with the top-level object at `index` changed, read again so it stays one the agent's call could make. */
export function changeObject(drawing: Drawing, index: number, changes: Partial<Transform>): Drawing {
  if (!drawing.objects[index]) return drawing;
  const objects = drawing.objects.map((object, at) => (at === index ? { ...object, ...changes } : object));
  return readDrawing({ ...drawing, objects }).drawing;
}

/** The document with the top-level object at `index` replaced (a path's points edited), read again. */
export function replaceObject(drawing: Drawing, index: number, object: unknown): Drawing {
  if (!drawing.objects[index]) return drawing;
  return readDrawing({ ...drawing, objects: drawing.objects.map((each, at) => (at === index ? object : each)) }).drawing;
}

/** The document with `object` added on top, read again (so its name is made unique), and where it landed; null when
 *  the drawing is already at its object limit and the new one could not be kept. */
export function addObject(drawing: Drawing, object: unknown): { drawing: Drawing; index: number | null } {
  const next = readDrawing({ ...drawing, objects: [...drawing.objects, object] }).drawing;
  return next.objects.length > drawing.objects.length ? { drawing: next, index: next.objects.length - 1 } : { drawing, index: null };
}
