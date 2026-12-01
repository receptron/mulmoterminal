import { describe, it, expect } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import { placedCorners } from "../../../plugins/drawVector/bounds";
import { CORNER_HANDLES, addObject, changeObject, dragTransform, replaceObject } from "../../../plugins/drawVector/transformEditing";
import { MAX_OBJECTS } from "../../../plugins/drawVector/drawing";
import type { VectorObject } from "../../../plugins/drawVector/objects";

const CLOSE = 6;
const SAMPLES = 300;

function only(raw: Record<string, unknown>): VectorObject {
  const [object] = readDrawing({ objects: [raw] }).drawing.objects;
  if (!object) throw new Error("dropped");
  return object;
}

const rect = only({ kind: "rect", width: 40, height: 20, x: 100, y: 100 });

describe("dragTransform", () => {
  it("moves by the drag", () => {
    expect(dragTransform(rect, "move", { x: 0, y: 0 }, { x: 5, y: -3 }, false)).toEqual({ x: 105, y: 97, rotation: 0, scaleX: 1, scaleY: 1 });
  });

  it("scales about the object's point so the dragged corner lands under the pointer, at any turn", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed)).forEach((random) => {
      const object = only({
        kind: "rect",
        width: 10 + random.below(90),
        height: 10 + random.below(90),
        x: random.below(300),
        y: random.below(300),
        rotation: random.below(360) - 179,
        scaleX: 0.5 + random.below(30) / 10,
        scaleY: 0.5 + random.below(30) / 10,
      });
      const index = random.below(CORNER_HANDLES.length);
      const corner = CORNER_HANDLES[index] ?? "se";
      const from = placedCorners(object)[index] ?? { x: 0, y: 0 };
      // Outward from the object's point along the corner's own direction, so the scale stays positive.
      const grow = 1 + random.below(20) / 10;
      const to = { x: object.x + (from.x - object.x) * grow, y: object.y + (from.y - object.y) * grow };
      const scaled = { ...object, ...dragTransform(object, corner, from, to, false) };
      const landed = placedCorners(scaled)[index];
      expect(landed?.x).toBeCloseTo(to.x, CLOSE);
      expect(landed?.y).toBeCloseTo(to.y, CLOSE);
      expect(scaled.x).toBe(object.x);
      expect(scaled.rotation).toBe(object.rotation);
    });
  });

  it("never flips the object when a corner is dragged past its point, and keeps proportions with Shift", () => {
    const past = dragTransform(rect, "se", { x: 120, y: 110 }, { x: 50, y: 50 }, false);
    expect(past.scaleX).toBeGreaterThan(0);
    expect(past.scaleY).toBeGreaterThan(0);
    const even = dragTransform(rect, "se", { x: 120, y: 110 }, { x: 160, y: 112 }, true);
    expect(even.scaleX).toBeCloseTo(3, CLOSE);
    expect(even.scaleY).toBeCloseTo(3, CLOSE);
    const shrunk = dragTransform(rect, "se", { x: 120, y: 110 }, { x: 110, y: 110 }, true);
    expect(shrunk.scaleX).toBeCloseTo(0.5, CLOSE);
    expect(shrunk.scaleY).toBeCloseTo(0.5, CLOSE);
  });

  it("turns by as much as the pointer swings round the object's point, snapping with Shift", () => {
    const above = { x: 100, y: 0 };
    expect(dragTransform(rect, "rotate", above, { x: 200, y: 100 }, false).rotation).toBeCloseTo(90, CLOSE);
    expect(dragTransform({ ...rect, rotation: 30 }, "rotate", above, { x: 200, y: 100 }, false).rotation).toBeCloseTo(120, CLOSE);
    expect(dragTransform(rect, "rotate", above, { x: 130, y: 0 }, true).rotation).toBe(15);
  });

  it("turns nothing on a press alone, wherever the handle sits, and keeps the turn on the point itself", () => {
    const text = only({ kind: "text", text: "abc", x: 50, y: 50, rotation: 20 });
    const handle = { x: 59, y: 42 };
    expect(dragTransform(text, "rotate", handle, handle, false).rotation).toBeCloseTo(20, CLOSE);
    expect(dragTransform({ ...rect, rotation: 30 }, "rotate", { x: 100, y: 0 }, { x: 100, y: 100 }, false).rotation).toBe(30);
    expect(dragTransform({ ...rect, rotation: 30 }, "rotate", { x: 100, y: 100 }, { x: 0, y: 0 }, false).rotation).toBe(30);
  });

  it("leaves an axis the corner does not reach along as it was", () => {
    const line = only({ kind: "line", x1: 0, y1: 0, x2: 100, y2: 0 });
    expect(dragTransform(line, "se", { x: 100, y: 0 }, { x: 200, y: 50 }, false)).toMatchObject({ scaleX: 2, scaleY: 1 });
  });
});

describe("changeObject", () => {
  it("changes one top-level object and reads the document again", () => {
    const drawing = readDrawing({
      objects: [
        { kind: "rect", name: "a" },
        { kind: "rect", name: "b" },
      ],
    }).drawing;
    const changed = changeObject(drawing, 1, { x: 9, scaleX: 500 });
    expect(changed.objects[1]).toMatchObject({ x: 9, scaleX: 100 });
    expect(changed.objects[0]).toEqual(drawing.objects[0]);
    expect(changeObject(drawing, 5, { x: 1 })).toBe(drawing);
  });
});

describe("addObject", () => {
  it("adds on top under a free name, and says when a full drawing could not keep it", () => {
    const drawing = readDrawing({ objects: [{ kind: "path", name: "path" }] }).drawing;
    const added = addObject(drawing, { kind: "path", name: "path" });
    expect(added.index).toBe(1);
    expect(added.drawing.objects[1]?.name).toBe("path 2");
    const full = readDrawing({ objects: Array.from({ length: MAX_OBJECTS }, () => ({ kind: "rect" })) }).drawing;
    expect(addObject(full, { kind: "path" })).toEqual({ drawing: full, index: null });
  });
});

describe("replaceObject", () => {
  it("replaces one top-level object and reads the document again, leaving it alone for an index that is not there", () => {
    const drawing = readDrawing({
      objects: [
        { kind: "rect", name: "a" },
        { kind: "rect", name: "b" },
      ],
    }).drawing;
    const replaced = replaceObject(drawing, 0, { kind: "ellipse", name: "b", rx: -5 });
    expect(replaced.objects.map((object) => [object.kind, object.name])).toEqual([
      ["ellipse", "b"],
      ["rect", "b 2"],
    ]);
    expect(replaced.objects[0]).toMatchObject({ rx: 0 });
    expect(replaceObject(drawing, 4, { kind: "rect" })).toBe(drawing);
  });
});
