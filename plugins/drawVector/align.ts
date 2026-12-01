import { readDrawing, type Drawing } from "./drawing.js";
import { placedCorners, type Bounds } from "./bounds.js";
import type { VectorObject } from "./objects.js";

// Lining up top-level objects by their boxes on the drawing: each is moved by changing its x and y, so a
// group moves as one and nothing is reshaped.

export const ALIGN_EDGES = ["left", "centre", "right", "top", "middle", "bottom"] as const;
export type AlignEdge = (typeof ALIGN_EDGES)[number];
export const DISTRIBUTE_AXES = ["horizontal", "vertical"] as const;
export type DistributeAxis = (typeof DISTRIBUTE_AXES)[number];

/** Align needs two objects; distribute three, since the outer two stay put. */
export const MIN_TO_ALIGN = 2;
export const MIN_TO_DISTRIBUTE = 3;

/** The object's box on the drawing, after its transform; null when it draws nothing. */
export function boxOnDrawing(object: VectorObject): Bounds | null {
  const corners = placedCorners(object);
  if (corners.length === 0) return null;
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

interface Boxed {
  index: number;
  box: Bounds;
}

/** The distinct top-level objects at `indices` that are shown, draw something and may be moved (not locked), with their boxes. */
function movable(drawing: Drawing, indices: readonly number[]): Boxed[] {
  return [...new Set(indices)].flatMap((index) => {
    const object = drawing.objects[index];
    const box = object && object.visible && !object.locked ? boxOnDrawing(object) : null;
    return box ? [{ index, box }] : [];
  });
}

/** How many of the selected top-level objects align and distribute would move: what decides whether they are offered. */
export const movableCount = (drawing: Drawing, indices: readonly number[]): number => movable(drawing, indices).length;

/** The document with the top-level objects at `index` moved by their offsets, read again. */
function shifted(drawing: Drawing, offsets: ReadonlyMap<number, { dx: number; dy: number }>): Drawing {
  const objects = drawing.objects.map((object, index) => {
    const offset = offsets.get(index);
    return offset ? { ...object, x: object.x + offset.dx, y: object.y + offset.dy } : object;
  });
  return readDrawing({ ...drawing, objects }).drawing;
}

/** How far a box moves to meet `edge` of the selection's own box. */
function offsetTo(edge: AlignEdge, box: Bounds, around: Bounds): { dx: number; dy: number } {
  const centre = (low: number, high: number) => (low + high) / 2;
  switch (edge) {
    case "left":
      return { dx: around.minX - box.minX, dy: 0 };
    case "centre":
      return { dx: centre(around.minX, around.maxX) - centre(box.minX, box.maxX), dy: 0 };
    case "right":
      return { dx: around.maxX - box.maxX, dy: 0 };
    case "top":
      return { dx: 0, dy: around.minY - box.minY };
    case "middle":
      return { dx: 0, dy: centre(around.minY, around.maxY) - centre(box.minY, box.maxY) };
    case "bottom":
      return { dx: 0, dy: around.maxY - box.maxY };
  }
}

/** The selected top-level objects lined up on one edge or centre line of the box around them all. */
export function alignObjects(drawing: Drawing, indices: readonly number[], edge: AlignEdge): Drawing {
  const boxed = movable(drawing, indices);
  if (boxed.length < MIN_TO_ALIGN) return drawing;
  const around: Bounds = {
    minX: Math.min(...boxed.map(({ box }) => box.minX)),
    minY: Math.min(...boxed.map(({ box }) => box.minY)),
    maxX: Math.max(...boxed.map(({ box }) => box.maxX)),
    maxY: Math.max(...boxed.map(({ box }) => box.maxY)),
  };
  return shifted(drawing, new Map(boxed.map(({ index, box }) => [index, offsetTo(edge, box, around)])));
}

/** The selected top-level objects spaced so their centres are even along `axis`, the outermost two kept where they are. */
export function distributeObjects(drawing: Drawing, indices: readonly number[], axis: DistributeAxis): Drawing {
  const centreOf = ({ box }: Boxed): number => (axis === "horizontal" ? (box.minX + box.maxX) / 2 : (box.minY + box.maxY) / 2);
  const boxed = movable(drawing, indices).sort((a, b) => centreOf(a) - centreOf(b));
  const first = boxed[0];
  const last = boxed.at(-1);
  if (boxed.length < MIN_TO_DISTRIBUTE || !first || !last) return drawing;
  const step = (centreOf(last) - centreOf(first)) / (boxed.length - 1);
  const offsets = boxed.map((each, order): [number, { dx: number; dy: number }] => {
    const move = centreOf(first) + step * order - centreOf(each);
    return [each.index, axis === "horizontal" ? { dx: move, dy: 0 } : { dx: 0, dy: move }];
  });
  return shifted(drawing, new Map(offsets));
}
