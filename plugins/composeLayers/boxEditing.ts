import { MAX_BOX_PX, normalizeRotation, type Box, type Layer } from "./layers.js";

// A layer's box under the user's hands, in document pixels: where its corners are once it is turned,
// what a drag of its body, a corner or the rotate handle makes of it, and which layer is under a point.

export interface Point {
  x: number;
  y: number;
}

export type TurnedBox = Box & { rotation: number };

export const CORNERS = ["nw", "ne", "se", "sw"] as const;
export type Corner = (typeof CORNERS)[number];
export type BoxHandle = "move" | Corner | "rotate";

const TO_RADIANS = Math.PI / 180;
const TO_DEGREES = 180 / Math.PI;
const QUARTER_TURN_DEGREES = 90;
export const SNAP_DEGREES = 15;

/** Which side of the centre each corner is on, along the box's own width and height. */
const CORNER_SIGNS: Record<Corner, [number, number]> = { nw: [-1, -1], ne: [1, -1], se: [1, 1], sw: [-1, 1] };

const centreOf = (box: Box): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/** `offset` in the box's own axes, turned by its rotation into the document's. */
function turned(offset: Point, rotation: number): Point {
  const cos = Math.cos(rotation * TO_RADIANS);
  const sin = Math.sin(rotation * TO_RADIANS);
  return { x: offset.x * cos - offset.y * sin, y: offset.x * sin + offset.y * cos };
}

/** The document's `vector` in the box's own axes: the inverse of `turned`. */
const unturned = (vector: Point, rotation: number): Point => turned(vector, -rotation);

/** A corner of the box where it is on the document, after the box turns about its centre. */
export function cornerPoint(box: TurnedBox, corner: Corner): Point {
  const [signX, signY] = CORNER_SIGNS[corner];
  const centre = centreOf(box);
  const offset = turned({ x: (signX * box.width) / 2, y: (signY * box.height) / 2 }, box.rotation);
  return { x: centre.x + offset.x, y: centre.y + offset.y };
}

const OPPOSITE: Record<Corner, Corner> = { nw: "se", ne: "sw", se: "nw", sw: "ne" };
const clampSize = (size: number): number => Math.min(MAX_BOX_PX, Math.max(1, size));

/** The box resized by dragging `corner` by `delta` (document pixels), the opposite corner held where it is. */
function resize(box: TurnedBox, corner: Corner, delta: Point, keepAspect: boolean): TurnedBox {
  const [signX, signY] = CORNER_SIGNS[corner];
  const local = unturned(delta, box.rotation);
  const grownWidth = clampSize(box.width + signX * local.x);
  const grownHeight = clampSize(box.height + signY * local.y);
  // With the proportions kept, the side that changed the most (relatively, growing or shrinking alike) decides, so the
  // corner stays near the pointer; the scale is held where neither side passes its limit, which clamping each side
  // alone would distort.
  const widthRatio = grownWidth / box.width;
  const heightRatio = grownHeight / box.height;
  const wanted = Math.abs(Math.log(widthRatio)) >= Math.abs(Math.log(heightRatio)) ? widthRatio : heightRatio;
  const scale = Math.min(MAX_BOX_PX / box.width, MAX_BOX_PX / box.height, Math.max(1 / box.width, 1 / box.height, wanted));
  const width = keepAspect ? box.width * scale : grownWidth;
  const height = keepAspect ? box.height * scale : grownHeight;
  const anchor = cornerPoint(box, OPPOSITE[corner]);
  const towardCorner = turned({ x: (signX * width) / 2, y: (signY * height) / 2 }, box.rotation);
  return { x: anchor.x + towardCorner.x - width / 2, y: anchor.y + towardCorner.y - height / 2, width, height, rotation: box.rotation };
}

/** The turn that puts the rotate handle (above the top edge's middle) under `pointer`; `snap` rounds it to SNAP_DEGREES. */
function rotateTo(box: TurnedBox, pointer: Point, snap: boolean): TurnedBox {
  const centre = centreOf(box);
  // On the centre there is no direction to turn to: the turn stays as it was rather than jumping to atan2(0, 0).
  if (pointer.x === centre.x && pointer.y === centre.y) return box;
  const degrees = Math.atan2(pointer.y - centre.y, pointer.x - centre.x) * TO_DEGREES + QUARTER_TURN_DEGREES;
  const rotation = normalizeRotation(snap ? Math.round(degrees / SNAP_DEGREES) * SNAP_DEGREES : degrees);
  return { ...box, rotation };
}

export interface DragOptions {
  /** Shift: keep the proportions while resizing, snap while rotating. */
  constrain: boolean;
}

/** The box after its `handle` was dragged from `from` to `to` (document pixels), starting from the box as it was when the drag began. */
export function dragBox(start: TurnedBox, handle: BoxHandle, from: Point, to: Point, options: DragOptions): TurnedBox {
  const delta = { x: to.x - from.x, y: to.y - from.y };
  if (handle === "move") return { ...start, x: start.x + delta.x, y: start.y + delta.y };
  if (handle === "rotate") return rotateTo(start, to, options.constrain);
  return resize(start, handle, delta, options.constrain);
}

/** Whether `point` is inside the box once it is turned. */
export function boxContains(box: TurnedBox, point: Point): boolean {
  const centre = centreOf(box);
  const local = unturned({ x: point.x - centre.x, y: point.y - centre.y }, box.rotation);
  return Math.abs(local.x) <= box.width / 2 && Math.abs(local.y) <= box.height / 2;
}

/** The index of the topmost layer the user can pick at `point`: shown, not locked, and under it. Null when none is. */
export function layerAt(layers: readonly Layer[], point: Point): number | null {
  const fromTop = [...layers].reverse().findIndex((layer) => layer.visible && !layer.locked && boxContains(layer, point));
  return fromTop === -1 ? null : layers.length - 1 - fromTop;
}
