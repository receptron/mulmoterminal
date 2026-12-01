import { placed, unplaced } from "./bounds.js";
import type { PathObject, PathPoint, Point } from "./objects.js";

// A path's points under the user's hands. The pointer arrives in drawing units and is taken back through
// the path's transform, so a path that has been moved, turned or scaled is edited where it is shown.

export type PathHandleSide = "in" | "out";

export interface PathGrip {
  kind: "anchor" | PathHandleSide;
  index: number;
  /** Where it is on the drawing. */
  at: Point;
  /** For a handle, its anchor on the drawing, so a line can join them. */
  anchor?: Point;
}

const plus = (point: Point, offset: Point): Point => ({ x: point.x + offset.x, y: point.y + offset.y });
const minus = (point: Point, from: Point): Point => ({ x: point.x - from.x, y: point.y - from.y });
const OPPOSITE: Record<PathHandleSide, PathHandleSide> = { in: "out", out: "in" };
// Turned round without writing -0 into the document: it prints as 0 but is not equal to it everywhere.
const negated = (value: number): number => (value === 0 ? 0 : -value);

/** Every anchor and handle of the path, placed on the drawing. Handles first, so anchors draw on top of them. */
export function pathGrips(path: PathObject): PathGrip[] {
  const handles = path.points.flatMap((point, index) =>
    (["in", "out"] as const).flatMap((side) => {
      const offset = point[side];
      return offset ? [{ kind: side, index, at: placed(path, plus(point, offset)), anchor: placed(path, point) }] : [];
    }),
  );
  const anchors = path.points.map((point, index) => ({ kind: "anchor" as const, index, at: placed(path, point) }));
  return [...handles, ...anchors];
}

const withPoint = (path: PathObject, index: number, point: PathPoint): PathObject => ({
  ...path,
  points: path.points.map((each, at) => (at === index ? point : each)),
});

/** The anchor at `index` moved to `to` (drawing units); its handles, being offsets, come with it. */
export function moveAnchor(path: PathObject, index: number, to: Point): PathObject {
  const point = path.points[index];
  if (!point) return path;
  return withPoint(path, index, { ...point, ...unplaced(path, to) });
}

/** The handle on `side` of the point moved to `to`; unless `alone`, the opposite handle is turned to stay in line
 *  with it, keeping its own length, as a smooth point does. */
export function moveHandle(path: PathObject, index: number, side: PathHandleSide, to: Point, alone: boolean): PathObject {
  const point = path.points[index];
  if (!point) return path;
  const offset = minus(unplaced(path, to), point);
  const opposite = point[OPPOSITE[side]];
  const length = Math.hypot(offset.x, offset.y);
  if (alone || !opposite || length === 0) return withPoint(path, index, { ...point, [side]: offset });
  const keep = Math.hypot(opposite.x, opposite.y) / length;
  return withPoint(path, index, { ...point, [side]: offset, [OPPOSITE[side]]: { x: negated(offset.x * keep), y: negated(offset.y * keep) } });
}

export function removePoint(path: PathObject, index: number): PathObject {
  if (!path.points[index]) return path;
  const points = path.points.filter((_point, at) => at !== index);
  // A closed shape needs three points; fewer is an open line.
  return { ...path, points, closed: path.closed && points.length > 2 };
}

/** The pen's press: a point added at the end of the path, at `at` (drawing units), with no handles yet. */
export const addPoint = (path: PathObject, at: Point): PathObject => ({ ...path, points: [...path.points, unplaced(path, at)] });

/** The pen's drag after a press: the last point's curve pulled out, its out handle under the pointer and its in
 *  handle mirrored, so the curve passes smoothly through it. */
export function pullLastPoint(path: PathObject, pointer: Point): PathObject {
  const index = path.points.length - 1;
  const last = path.points[index];
  if (!last) return path;
  const out = minus(unplaced(path, pointer), last);
  if (out.x === 0 && out.y === 0) return withPoint(path, index, { x: last.x, y: last.y });
  return withPoint(path, index, { x: last.x, y: last.y, in: { x: negated(out.x), y: negated(out.y) }, out });
}

/** Whether a pen press at `at` lands on the path's first point (within `tolerance` drawing units), closing it. */
export function closesAt(path: PathObject, at: Point, tolerance: number): boolean {
  const first = path.points[0];
  if (!first || path.points.length < 2 || path.closed) return false;
  const placedFirst = placed(path, first);
  return Math.hypot(at.x - placedFirst.x, at.y - placedFirst.y) <= tolerance;
}

/** A new, empty path at the drawing's origin, outlined as an open path is: what the pen starts. */
export const newPath = (name: string): Record<string, unknown> => ({ kind: "path", name, points: [], closed: false });
