import { describe, it, expect } from "vitest";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import { placed } from "../../../plugins/drawVector/bounds";
import type { PathObject } from "../../../plugins/drawVector/objects";
import { addPoint, closesAt, moveAnchor, moveHandle, newPath, pathGrips, pullLastPoint, removePoint } from "../../../plugins/drawVector/pathEditing";

const CLOSE = 6;
const SAMPLES = 300;

function path(raw: Record<string, unknown>): PathObject {
  const [object] = readDrawing({ objects: [{ kind: "path", ...raw }] }).drawing.objects;
  if (object?.kind !== "path") throw new Error("no path");
  return object;
}

/** A path somewhere on the drawing, turned and scaled, with a few points and handles. */
function generatedPath(random: SeededRandom): PathObject {
  return path({
    x: random.below(400) - 200,
    y: random.below(400) - 200,
    rotation: random.below(360) - 179,
    scaleX: 0.2 + random.below(40) / 10,
    scaleY: 0.2 + random.below(40) / 10,
    points: Array.from({ length: 2 + random.below(4) }, () => ({
      x: random.below(200) - 100,
      y: random.below(200) - 100,
      ...(random.below(2) ? { in: { x: random.below(40) - 20, y: random.below(40) - 20 } } : {}),
      ...(random.below(2) ? { out: { x: random.below(40) - 20, y: random.below(40) - 20 } } : {}),
    })),
  });
}

const expectAt = (actual: { x: number; y: number } | undefined, expected: { x: number; y: number }) => {
  expect(actual?.x).toBeCloseTo(expected.x, CLOSE);
  expect(actual?.y).toBeCloseTo(expected.y, CLOSE);
};

describe("moveAnchor", () => {
  it("puts the anchor under the pointer wherever the path is, its handles coming along", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed)).forEach((random) => {
      const start = generatedPath(random);
      const index = random.below(start.points.length);
      const to = { x: random.below(600) - 300, y: random.below(600) - 300 };
      const moved = moveAnchor(start, index, to);
      const point = moved.points[index];
      expectAt(point && placed(moved, point), to);
      expect(point?.in).toEqual(start.points[index]?.in);
      expect(point?.out).toEqual(start.points[index]?.out);
      expect(moved.points.filter((_point, at) => at !== index)).toEqual(start.points.filter((_point, at) => at !== index));
    });
  });
});

describe("moveHandle", () => {
  it("puts the handle under the pointer and keeps the opposite one in line at its own length", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed + SAMPLES)).forEach((random) => {
      const start = path({
        rotation: random.below(360) - 179,
        scaleX: 1 + random.below(3),
        scaleY: 1 + random.below(3),
        points: [{ x: 10, y: 10, in: { x: -5, y: 2 }, out: { x: 7, y: 1 } }],
      });
      const to = { x: random.below(100) - 50, y: random.below(100) - 50 };
      const moved = moveHandle(start, 0, "out", to, false);
      const point = moved.points[0];
      if (!point?.out || !point.in) throw new Error("handles lost");
      expectAt(placed(moved, { x: point.x + point.out.x, y: point.y + point.out.y }), to);
      const outLength = Math.hypot(point.out.x, point.out.y);
      if (outLength === 0) return;
      expect(Math.hypot(point.in.x, point.in.y)).toBeCloseTo(Math.hypot(5, 2), CLOSE);
      // In line: the in handle points exactly opposite the out handle.
      expect(point.in.x * point.out.y - point.in.y * point.out.x).toBeCloseTo(0, CLOSE);
      expect(point.in.x * point.out.x + point.in.y * point.out.y).toBeLessThan(0);
    });
  });

  it("moves a handle alone with Alt, and a lone handle without inventing its opposite", () => {
    const start = path({
      points: [
        { x: 0, y: 0, in: { x: -5, y: 0 }, out: { x: 5, y: 0 } },
        { x: 9, y: 9, out: { x: 1, y: 1 } },
      ],
    });
    expect(moveHandle(start, 0, "out", { x: 0, y: 8 }, true).points[0]).toEqual({ x: 0, y: 0, in: { x: -5, y: 0 }, out: { x: 0, y: 8 } });
    expect(moveHandle(start, 1, "out", { x: 12, y: 9 }, false).points[1]).toEqual({ x: 9, y: 9, out: { x: 3, y: 0 } });
    expect(moveHandle(start, 4, "out", { x: 0, y: 0 }, false)).toBe(start);
  });
});

describe("removePoint", () => {
  it("removes the point, and opens a closed shape left with fewer than three", () => {
    const triangle = path({
      closed: true,
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 5, y: 8 },
      ],
    });
    expect(removePoint(triangle, 1)).toMatchObject({
      closed: false,
      points: [
        { x: 0, y: 0 },
        { x: 5, y: 8 },
      ],
    });
    const square = path({
      closed: true,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
    });
    expect(removePoint(square, 0).closed).toBe(true);
    expect(removePoint(square, 9)).toBe(square);
  });
});

describe("the pen", () => {
  it("adds a point where it is pressed and pulls out a smooth curve through it, wherever the path is", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed + 2 * SAMPLES)).forEach((random) => {
      const start = generatedPath(random);
      const at = { x: random.below(300), y: random.below(300) };
      const added = addPoint(start, at);
      const last = added.points.at(-1);
      expectAt(last && placed(added, last), at);
      const pointer = { x: at.x + random.below(60) - 30, y: at.y + random.below(60) - 30 };
      const pulled = pullLastPoint(added, pointer);
      const curved = pulled.points.at(-1);
      if (!curved) throw new Error("no point");
      if (curved.out) {
        expectAt(placed(pulled, { x: curved.x + curved.out.x, y: curved.y + curved.out.y }), pointer);
        expect(curved.in?.x).toBe(curved.out.x === 0 ? 0 : -curved.out.x);
        expect(curved.in?.y).toBe(curved.out.y === 0 ? 0 : -curved.out.y);
      } else {
        expect(pointer).toEqual(at);
      }
    });
  });

  it("closes on a press near the first point of a path with two or more points, and only then", () => {
    const open = path({
      x: 100,
      y: 0,
      points: [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
      ],
    });
    expect(closesAt(open, { x: 103, y: 2 }, 5)).toBe(true);
    expect(closesAt(open, { x: 110, y: 0 }, 5)).toBe(false);
    expect(closesAt(path({ points: [{ x: 0, y: 0 }] }), { x: 0, y: 0 }, 5)).toBe(false);
    expect(closesAt({ ...open, closed: true }, { x: 100, y: 0 }, 5)).toBe(false);
  });

  it("starts an empty, outlined path", () => {
    const [made] = readDrawing({ objects: [newPath("path")] }).drawing.objects;
    expect(made).toMatchObject({ kind: "path", name: "path", points: [], closed: false, fill: null, stroke: { colour: "#000000" } });
  });
});

describe("pathGrips", () => {
  it("lists handles then anchors, each where it is on the drawing", () => {
    const grips = pathGrips(
      path({
        x: 10,
        y: 20,
        points: [
          { x: 0, y: 0, out: { x: 5, y: 0 } },
          { x: 10, y: 0 },
        ],
      }),
    );
    expect(grips.map((grip) => [grip.kind, grip.index, grip.at])).toEqual([
      ["out", 0, { x: 15, y: 20 }],
      ["anchor", 0, { x: 10, y: 20 }],
      ["anchor", 1, { x: 20, y: 20 }],
    ]);
    expect(grips[0]?.anchor).toEqual({ x: 10, y: 20 });
  });
});

describe("negative zero", () => {
  it("never reaches the stored document, whatever turn the edit came through", () => {
    const turned = path({ rotation: 180, points: [{ x: 5, y: 5 }] });
    const moved = moveAnchor(addPoint(turned, { x: 0, y: 0 }), 0, { x: 0, y: 0 });
    const [stored] = readDrawing({ objects: [moved] }).drawing.objects;
    const points = stored?.kind === "path" ? stored.points : [];
    points.flatMap((point) => [point.x, point.y]).forEach((value) => expect(Object.is(value, -0)).toBe(false));
  });
});
