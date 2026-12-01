import { describe, it, expect } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import { localBounds, objectAt, placed, placedCorners, unplaced } from "../../../plugins/drawVector/bounds";
import type { VectorObject } from "../../../plugins/drawVector/objects";

const CLOSE = 6;
const SAMPLES = 300;

function only(raw: Record<string, unknown>): VectorObject {
  const [object] = readDrawing({ objects: [raw] }).drawing.objects;
  if (!object) throw new Error("dropped");
  return object;
}

describe("localBounds", () => {
  it("is each kind's box in its own coordinates", () => {
    expect(localBounds(only({ kind: "rect", width: 20, height: 10 }))).toEqual({ minX: -10, minY: -5, maxX: 10, maxY: 5 });
    expect(localBounds(only({ kind: "ellipse", rx: 4, ry: 2 }))).toEqual({ minX: -4, minY: -2, maxX: 4, maxY: 2 });
    expect(localBounds(only({ kind: "line", x1: 5, y1: -1, x2: -3, y2: 7 }))).toEqual({ minX: -3, minY: -1, maxX: 5, maxY: 7 });
    expect(
      localBounds(
        only({
          kind: "path",
          points: [
            { x: 0, y: 0, out: { x: 0, y: -10 } },
            { x: 10, y: 5 },
          ],
        }),
      ),
    ).toEqual({ minX: 0, minY: -10, maxX: 10, maxY: 5 });
    expect(localBounds(only({ kind: "path", points: [] }))).toBeNull();
    expect(localBounds(only({ kind: "group", children: [] }))).toBeNull();
  });

  it("estimates text from its longest line and its anchor", () => {
    const start = localBounds(only({ kind: "text", text: "abcd\nab", size: 10 }));
    expect(start?.minX).toBe(0);
    expect(start?.maxX).toBeCloseTo(24, CLOSE);
    expect(localBounds(only({ kind: "text", text: "abcd", size: 10, align: "middle" }))?.minX).toBeCloseTo(-12, CLOSE);
    expect(localBounds(only({ kind: "text", text: "abcd", size: 10, align: "end" }))?.maxX).toBeCloseTo(0, CLOSE);
  });

  it("leaves a hidden child out of a group's box, and gives a group of hidden children none, so it cannot be picked", () => {
    const partly = only({
      kind: "group",
      children: [
        { kind: "rect", width: 2, height: 2 },
        { kind: "rect", width: 100, height: 100, visible: false },
      ],
    });
    expect(localBounds(partly)).toEqual({ minX: -1, minY: -1, maxX: 1, maxY: 1 });
    const empty = only({ kind: "group", x: 100, y: 100, children: [{ kind: "rect", width: 100, height: 100, visible: false }] });
    expect(localBounds(empty)).toBeNull();
    expect(objectAt([empty], { x: 100, y: 100 })).toBeNull();
  });

  it("is the union of a group's children, each placed by its own transform", () => {
    const group = only({
      kind: "group",
      children: [
        { kind: "rect", width: 2, height: 2, x: 10, y: 0 },
        { kind: "rect", width: 2, height: 2, x: -10, y: 5, scaleX: 2 },
      ],
    });
    expect(localBounds(group)).toEqual({ minX: -12, minY: -1, maxX: 11, maxY: 6 });
  });
});

describe("placed and unplaced", () => {
  it("are inverses at any transform", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed)).forEach((random) => {
      const transform = {
        x: random.below(400) - 200,
        y: random.below(400),
        rotation: random.below(360) - 179,
        scaleX: 0.1 + random.below(50) / 10,
        scaleY: 0.1 + random.below(50) / 10,
      };
      const point = { x: random.below(200) - 100, y: random.below(200) - 100 };
      const back = unplaced(transform, placed(transform, point));
      expect(back.x).toBeCloseTo(point.x, CLOSE);
      expect(back.y).toBeCloseTo(point.y, CLOSE);
    });
  });

  it("scales, then turns, then moves, as the SVG transform does", () => {
    const corner = placedCorners(only({ kind: "rect", width: 20, height: 10, x: 100, y: 50, rotation: 90, scaleX: 2 }))[0];
    // The top-left (-10, -5) scaled to (-20, -5), turned a quarter clockwise to (5, -20), moved to (105, 30).
    expect(corner?.x).toBeCloseTo(105, CLOSE);
    expect(corner?.y).toBeCloseTo(30, CLOSE);
  });
});

describe("objectAt", () => {
  const { objects } = readDrawing({
    objects: [
      { kind: "rect", name: "back", width: 200, height: 200, x: 100, y: 100 },
      { kind: "rect", name: "card", width: 20, height: 20, x: 50, y: 50, rotation: 45 },
      { kind: "line", name: "rule", x: 0, y: 150, x1: 0, y1: 0, x2: 200, y2: 0 },
      { kind: "rect", name: "hidden", visible: false, x: 50, y: 50 },
      { kind: "rect", name: "pinned", locked: true, width: 10, height: 10, x: 180, y: 20 },
    ],
  }).drawing;

  it("picks the topmost object that is shown and not locked, inside its turned box", () => {
    expect(objectAt(objects, { x: 50, y: 50 })).toBe(1);
    // Inside the card's unturned square but outside the turned one: the background is under it.
    expect(objectAt(objects, { x: 59, y: 59 })).toBe(0);
    expect(objectAt(objects, { x: 180, y: 20 })).toBe(0);
    expect(objectAt(objects, { x: 500, y: 500 })).toBeNull();
  });

  it("picks a thin line within the tolerance", () => {
    expect(objectAt(objects, { x: 100, y: 153 })).toBe(0);
    expect(objectAt(objects, { x: 100, y: 153 }, 4)).toBe(2);
  });
});
