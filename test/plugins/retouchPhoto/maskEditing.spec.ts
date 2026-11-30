import { describe, it, expect } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import { BRUSH_LONG_SIDE } from "../../../plugins/retouchPhoto/brush";
import { dragMaskHandle, invertShape, maskHandles, newMask, type HandlePoint } from "../../../plugins/retouchPhoto/maskEditing";
import { isMasksShape, MAX_MASKS, maskWeight, type LinearShape, type Mask, type RadialShape } from "../../../plugins/retouchPhoto/masks";

const CLOSE = 6;
const HEIGHT_PX = 300;
const SAMPLES = 200;

function radialShapes(count: number): { shape: RadialShape; aspect: number }[] {
  const next = seededRandom(7).fraction;
  return Array.from({ length: count }, () => ({
    shape: {
      kind: "radial" as const,
      cx: 0.2 + next() * 0.6,
      cy: 0.2 + next() * 0.6,
      rx: 0.05 + next() * 0.3,
      ry: 0.05 + next() * 0.3,
      angle: -179 + next() * 358,
      feather: 0,
      invert: false,
    },
    aspect: 0.5 + next() * 1.5,
  }));
}

const point = (points: HandlePoint[], handle: HandlePoint["handle"]): HandlePoint => {
  const found = points.find((entry) => entry.handle === handle);
  if (!found) throw new Error(`no ${handle} handle`);
  return found;
};

/** The point a share `t` of the way from the centre to a handle. */
const along = (shape: RadialShape, handle: HandlePoint, t: number): [number, number] => [
  shape.cx + (handle.x - shape.cx) * t,
  shape.cy + (handle.y - shape.cy) * t,
];

describe("maskHandles", () => {
  it("puts a gradient's handles at its two ends", () => {
    const shape: LinearShape = { kind: "linear", x1: 0.1, y1: 0.2, x2: 0.3, y2: 0.9 };
    expect(maskHandles(shape, 1.5)).toEqual([
      { handle: "start", x: 0.1, y: 0.2 },
      { handle: "end", x: 0.3, y: 0.9 },
    ]);
  });

  it("puts an ellipse's radius handles on its edge, at the ends of its two axes, whatever its angle and the frame's shape", () => {
    radialShapes(SAMPLES).forEach(({ shape, aspect }) => {
      const width = HEIGHT_PX * aspect;
      const handles = maskHandles(shape, aspect);
      expect(point(handles, "centre")).toEqual({ handle: "centre", x: shape.cx, y: shape.cy });
      (["radiusX", "radiusY"] as const).forEach((name) => {
        const handle = point(handles, name);
        const [insideX, insideY] = along(shape, handle, 0.98);
        const [outsideX, outsideY] = along(shape, handle, 1.02);
        expect(maskWeight(shape, insideX, insideY, width, HEIGHT_PX)).toBe(1);
        expect(maskWeight(shape, outsideX, outsideY, width, HEIGHT_PX)).toBe(0);
      });
    });
  });
});

describe("dragMaskHandle", () => {
  it("leaves a shape as it is when a handle is dropped where it already was", () => {
    radialShapes(SAMPLES).forEach(({ shape, aspect }) => {
      maskHandles(shape, aspect).forEach(({ handle, x, y }) => {
        const dropped = dragMaskHandle(shape, handle, x, y, aspect);
        expect(dropped.kind).toBe("radial");
        if (dropped.kind !== "radial") return;
        expect(dropped.cx).toBeCloseTo(shape.cx, CLOSE);
        expect(dropped.cy).toBeCloseTo(shape.cy, CLOSE);
        expect(dropped.rx).toBeCloseTo(shape.rx, CLOSE);
        expect(dropped.ry).toBeCloseTo(shape.ry, CLOSE);
        expect(dropped.angle).toBeCloseTo(shape.angle, CLOSE - 2);
      });
    });
  });

  it("moves a gradient's end, held to the frame", () => {
    const shape: LinearShape = { kind: "linear", x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 };
    expect(dragMaskHandle(shape, "end", 0.7, 0.8, 1)).toEqual({ ...shape, x2: 0.7, y2: 0.8 });
    expect(dragMaskHandle(shape, "start", -0.3, 1.4, 1)).toEqual({ ...shape, x1: 0, y1: 1 });
  });

  it("moves an ellipse's centre without changing its size or angle", () => {
    const shape: RadialShape = { kind: "radial", cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.1, angle: 30, feather: 40, invert: true };
    expect(dragMaskHandle(shape, "centre", 0.3, 0.6, 1.5)).toEqual({ ...shape, cx: 0.3, cy: 0.6 });
  });

  it("turns and stretches an ellipse by its width handle, and only resizes it by its height handle", () => {
    const shape: RadialShape = { kind: "radial", cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.1, angle: 0, feather: 40, invert: false };
    const aspect = 2;
    // Straight below the centre by 0.3 of the height: clockwise a quarter, and 0.3 heights is 0.15 widths.
    const down = dragMaskHandle(shape, "radiusX", 0.5, 0.8, aspect);
    expect(down.kind === "radial" && down.angle).toBeCloseTo(90, CLOSE);
    expect(down.kind === "radial" && down.rx).toBeCloseTo(0.15, CLOSE);
    const taller = dragMaskHandle(shape, "radiusY", 0.6, 0.8, aspect);
    expect(taller).toEqual({ ...shape, ry: expect.closeTo(0.3, CLOSE) });
  });

  it("never lets a radius collapse to nothing", () => {
    const shape: RadialShape = { kind: "radial", cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.1, angle: 0, feather: 40, invert: false };
    const collapsed = dragMaskHandle(shape, "radiusX", 0.5, 0.5, 1);
    expect(collapsed.kind === "radial" && collapsed.rx).toBeGreaterThan(0);
  });
});

describe("invertShape", () => {
  it("turns an ellipse inside out and back", () => {
    const shape: RadialShape = { kind: "radial", cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.1, angle: 0, feather: 40, invert: false };
    expect(invertShape(shape)).toEqual({ ...shape, invert: true });
    expect(invertShape(invertShape(shape))).toEqual(shape);
  });

  it("runs a gradient the other way, which covers exactly the rest of the photo", () => {
    const shape: LinearShape = { kind: "linear", x1: 0.2, y1: 0.1, x2: 0.6, y2: 0.7 };
    const reversed = invertShape(shape);
    expect(invertShape(reversed)).toEqual(shape);
    const next = seededRandom(3).fraction;
    Array.from({ length: SAMPLES }, () => [next(), next()]).forEach(([x = 0, y = 0]) => {
      expect(maskWeight(reversed, x, y, 400, 300)).toBeCloseTo(1 - maskWeight(shape, x, y, 400, 300), CLOSE);
    });
  });
});

describe("newMask", () => {
  it("names a new mask by its kind and the first free number, adjusting nothing, in the stored shape", () => {
    const first = newMask("linear", []);
    expect(first).toMatchObject({ name: "gradient 1", adjustments: {} });
    const second = newMask("linear", first ? [first] : []);
    expect(second?.name).toBe("gradient 2");
    expect(newMask("radial", first ? [first] : [])?.name).toBe("ellipse 1");
    expect(isMasksShape([first, second])).toBe(true);
  });

  it("adds none past the limit", () => {
    const full: Mask[] = Array.from({ length: MAX_MASKS }, (_unused, index) => ({
      name: `m${index}`,
      shape: { kind: "linear", x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 },
      adjustments: {},
    }));
    expect(newMask("radial", full)).toBeNull();
  });
});

describe("brush masks", () => {
  it("start unpainted on a grid shaped to the frame, and have no handles to drag", () => {
    const wide = newMask("brush", [], 2);
    expect(wide?.name).toBe("brush 1");
    expect(wide?.shape).toEqual({ kind: "brush", columns: BRUSH_LONG_SIDE, rows: BRUSH_LONG_SIDE / 2, alpha: `0x${BRUSH_LONG_SIDE * (BRUSH_LONG_SIDE / 2)}` });
    expect(isMasksShape([wide])).toBe(true);
    if (!wide) return;
    expect(maskHandles(wide.shape, 2)).toEqual([]);
    expect(dragMaskHandle(wide.shape, "centre", 0.1, 0.1, 2)).toBe(wide.shape);
  });

  it("invert to their negative", () => {
    const shape = newMask("brush", [], 1)?.shape;
    expect(shape && invertShape(shape)).toEqual({ ...shape, alpha: `255x${BRUSH_LONG_SIDE * BRUSH_LONG_SIDE}` });
    expect(shape && invertShape(invertShape(shape))).toEqual(shape);
  });
});
