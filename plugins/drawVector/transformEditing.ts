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
const QUARTER_TURN_DEGREES = 90;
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

/** The turn that puts the rotate handle (above the object) under the pointer; on the origin itself the turn is kept. */
function rotateTo(start: Transform, pointer: Point, snap: boolean): Transform {
  if (pointer.x === start.x && pointer.y === start.y) return start;
  const degrees = Math.atan2(pointer.y - start.y, pointer.x - start.x) * TO_DEGREES + QUARTER_TURN_DEGREES;
  return { ...start, rotation: normalizeRotation(snap ? Math.round(degrees / SNAP_DEGREES) * SNAP_DEGREES : degrees) };
}

/** The object's transform after `handle` was dragged from `from` to `to` (drawing units); Shift is `constrain`. */
export function dragTransform(object: VectorObject, handle: TransformHandle, from: Point, to: Point, constrain: boolean): Transform {
  const start: Transform = { x: object.x, y: object.y, rotation: object.rotation, scaleX: object.scaleX, scaleY: object.scaleY };
  if (handle === "move") return { ...start, x: start.x + to.x - from.x, y: start.y + to.y - from.y };
  if (handle === "rotate") return rotateTo(start, to, constrain);
  return scaleTo(start, object, handle, to, constrain);
}

/** The document with the top-level object at `index` changed, read again so it stays one the agent's call could make. */
export function changeObject(drawing: Drawing, index: number, changes: Partial<Transform>): Drawing {
  if (!drawing.objects[index]) return drawing;
  const objects = drawing.objects.map((object, at) => (at === index ? { ...object, ...changes } : object));
  return readDrawing({ ...drawing, objects }).drawing;
}
