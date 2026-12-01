import { describe, it, expect } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import { alignObjects, ALIGN_EDGES, boxOnDrawing, distributeObjects, movableCount } from "../../../plugins/drawVector/align";

const CLOSE = 6;
const SAMPLES = 200;

const drawing = readDrawing({
  objects: [
    { kind: "rect", name: "a", width: 20, height: 10, x: 10, y: 10 },
    { kind: "rect", name: "b", width: 40, height: 20, x: 100, y: 50 },
    { kind: "ellipse", name: "c", rx: 5, ry: 5, x: 60, y: 90 },
    { kind: "rect", name: "pinned", width: 10, height: 10, x: 0, y: 0, locked: true },
  ],
}).drawing;

function box(objects: typeof drawing.objects, index: number) {
  const object = objects[index];
  return object ? boxOnDrawing(object) : null;
}

describe("boxOnDrawing", () => {
  it("is the object's box after its transform, and nothing for an empty object", () => {
    expect(box(drawing.objects, 1)).toEqual({ minX: 80, minY: 40, maxX: 120, maxY: 60 });
    const turned = readDrawing({ objects: [{ kind: "rect", width: 20, height: 10, x: 0, y: 0, rotation: 90 }] }).drawing.objects[0];
    const turnedBox = turned && boxOnDrawing(turned);
    expect(turnedBox?.maxX).toBeCloseTo(5, CLOSE);
    expect(turnedBox?.maxY).toBeCloseTo(10, CLOSE);
    const empty = readDrawing({ objects: [{ kind: "path", points: [] }] }).drawing.objects[0];
    expect(empty && boxOnDrawing(empty)).toBeNull();
  });
});

describe("alignObjects", () => {
  it("lines the selection up on an edge or a centre line of the box around them all", () => {
    const left = alignObjects(drawing, [0, 1, 2], "left");
    expect([0, 1, 2].map((index) => box(left.objects, index)?.minX)).toEqual([0, 0, 0]);
    const middle = alignObjects(drawing, [0, 1], "middle");
    expect(box(middle.objects, 0)?.minY).toBeCloseTo(27.5, CLOSE);
    expect(box(middle.objects, 1)?.minY).toBeCloseTo(22.5, CLOSE);
  });

  it("moves only x or y, keeps a locked object and one not selected where they are, and needs two objects", () => {
    const aligned = alignObjects(drawing, [0, 1, 3], "bottom");
    expect(aligned.objects[0]?.x).toBe(10);
    expect(aligned.objects[3]).toEqual(drawing.objects[3]);
    expect(aligned.objects[2]).toEqual(drawing.objects[2]);
    expect(alignObjects(drawing, [0, 3], "left")).toBe(drawing);
    expect(alignObjects(drawing, [0, 0], "left")).toBe(drawing);
  });

  it("leaves every selected box inside the box around them all, touching its edge", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed)).forEach((random) => {
      const objects = Array.from({ length: 2 + random.below(4) }, (_unused, index) => ({
        kind: "rect",
        name: `r${index}`,
        width: 1 + random.below(50),
        height: 1 + random.below(50),
        x: random.below(400),
        y: random.below(400),
        rotation: random.below(90),
      }));
      const start = readDrawing({ objects }).drawing;
      const indices = objects.map((_object, index) => index);
      const edge = random.pick(ALIGN_EDGES);
      const aligned = alignObjects(start, indices, edge);
      const boxes = indices.map((index) => box(aligned.objects, index));
      const key = (b: NonNullable<(typeof boxes)[number]>) =>
        ({ left: b.minX, right: b.maxX, top: b.minY, bottom: b.maxY, centre: (b.minX + b.maxX) / 2, middle: (b.minY + b.maxY) / 2 })[edge];
      const values = boxes.flatMap((b) => (b ? [key(b)] : []));
      values.forEach((value) => expect(value).toBeCloseTo(values[0] ?? 0, CLOSE));
    });
  });
});

describe("distributeObjects", () => {
  it("spaces centres evenly between the outermost two, which stay where they are", () => {
    const spread = distributeObjects(drawing, [0, 1, 2], "horizontal");
    const centres = [0, 2, 1].map((index) => {
      const b = box(spread.objects, index);
      return b ? (b.minX + b.maxX) / 2 : Number.NaN;
    });
    expect(centres[0]).toBeCloseTo(10, CLOSE);
    expect(centres[1]).toBeCloseTo(55, CLOSE);
    expect(centres[2]).toBeCloseTo(100, CLOSE);
    expect(spread.objects[2]?.y).toBe(90);
    const vertical = distributeObjects(drawing, [0, 1, 2], "vertical");
    expect(vertical.objects[1]?.y).toBeCloseTo(50, CLOSE);
    expect(vertical.objects[1]?.x).toBe(100);
  });

  it("needs three objects that may move", () => {
    expect(distributeObjects(drawing, [0, 1], "horizontal")).toBe(drawing);
    expect(distributeObjects(drawing, [0, 1, 3], "horizontal")).toBe(drawing);
  });
});

describe("movableCount", () => {
  it("counts only selected objects that are shown, unlocked and draw something, each once", () => {
    const scene = readDrawing({
      objects: [{ kind: "rect" }, { kind: "rect", visible: false }, { kind: "rect", locked: true }, { kind: "path", points: [] }, { kind: "rect" }],
    }).drawing;
    expect(movableCount(scene, [0, 1, 2, 3, 4, 4])).toBe(2);
    expect(alignObjects(scene, [0, 1], "left")).toBe(scene);
  });
});
