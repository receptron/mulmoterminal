import { describe, it, expect } from "vitest";
import { readDrawing, MAX_OBJECTS } from "../../../plugins/drawVector/drawing";
import { MAX_DEPTH, MAX_POINTS, type VectorObject } from "../../../plugins/drawVector/objects";

function only(raw: Record<string, unknown>): VectorObject {
  const [object] = readDrawing({ objects: [raw] }).drawing.objects;
  if (!object) throw new Error("dropped");
  return object;
}

describe("reading objects", () => {
  it("gives every object its place, turn, scale, opacity and visibility, clamped", () => {
    expect(only({ kind: "rect", name: " box ", x: 1e9, y: -4, rotation: 270, scaleX: 0, scaleY: 500, opacity: 150, visible: 0 })).toMatchObject({
      name: "box",
      x: 100_000,
      y: -4,
      rotation: -90,
      scaleX: 0.01,
      scaleY: 100,
      opacity: 100,
      visible: true,
    });
    expect(only({ kind: "rect", visible: false, locked: true })).toMatchObject({ visible: false, locked: true });
    expect(only({ kind: "rect" })).not.toHaveProperty("locked");
  });

  it("fills a shape in black unless told otherwise, and leaves a line and an open path unfilled but stroked", () => {
    expect(only({ kind: "ellipse" })).toMatchObject({ fill: "#000000", stroke: null });
    expect(only({ kind: "ellipse", fill: "#F00", stroke: "#00f" })).toMatchObject({ fill: "#ff0000", stroke: { colour: "#0000ff", width: 2 } });
    expect(only({ kind: "line", fill: "#f00" })).toMatchObject({ fill: null, stroke: { colour: "#000000" } });
    expect(only({ kind: "path", points: [] })).toMatchObject({ fill: null, stroke: { colour: "#000000" } });
    expect(only({ kind: "path", points: [], closed: true })).toMatchObject({ fill: "#000000" });
  });

  it("outlines in black an object told to have neither fill nor stroke, so something shows", () => {
    expect(only({ kind: "rect", fill: null, stroke: null })).toMatchObject({ fill: null, stroke: { colour: "#000000" } });
  });

  it("reads a stroke's width, dashes, caps and joins, dropping what is unusable", () => {
    expect(only({ kind: "rect", stroke: { colour: "#123", width: 3000, dash: [4, -1, "x", 2], cap: "round", join: "bevel" } })).toMatchObject({
      stroke: { colour: "#112233", width: 1000, dash: [4, 2], cap: "round", join: "bevel" },
    });
    expect(only({ kind: "rect", stroke: { colour: "#123", dash: [] } })).not.toHaveProperty("stroke.dash");
  });

  it("reads each kind's own fields", () => {
    expect(only({ kind: "rect", width: 40, height: 20, radius: 50 })).toMatchObject({ width: 40, height: 20, radius: 10 });
    expect(only({ kind: "polygon", sides: 40, radius: 30, inner: 2 })).toMatchObject({ sides: 32, radius: 30, inner: 1 });
    expect(only({ kind: "polygon", sides: 4.6 })).toMatchObject({ sides: 5 });
    expect(only({ kind: "polygon" })).not.toHaveProperty("inner");
    expect(only({ kind: "text", text: "Hi", weight: 651, align: "middle", font: "cursive" })).toMatchObject({
      text: "Hi",
      weight: 700,
      align: "middle",
      font: "sans-serif",
    });
    expect(only({ kind: "line", x1: 1, y1: 2, x2: 3, y2: 4 })).toMatchObject({ x1: 1, y1: 2, x2: 3, y2: 4 });
  });

  it("reads a path's points and their handles, and keeps at most the limit", () => {
    const path = only({ kind: "path", points: [{ x: 1, y: 2, out: { x: 3, y: 0 } }, "nope", { x: 5, y: 6, in: { x: -1, y: 1 } }] });
    expect(path.kind === "path" && path.points).toEqual([
      { x: 1, y: 2, out: { x: 3, y: 0 } },
      { x: 5, y: 6, in: { x: -1, y: 1 } },
    ]);
    const long = readDrawing({
      objects: [{ kind: "path", name: "trace", points: Array.from({ length: MAX_POINTS + 5 }, (_unused, index) => ({ x: index, y: 0 })) }],
    });
    const [trace] = long.drawing.objects;
    expect(trace?.kind === "path" && trace.points.length).toBe(MAX_POINTS);
    expect(long.problems).toEqual([`trace: only the first ${MAX_POINTS} points are kept`]);
    expect(readDrawing({ objects: [{ kind: "path", name: "p", points: [{ x: 1, y: 1 }, "nope", 3] }] }).problems).toEqual(["p: 2 unreadable points dropped"]);
  });
});

describe("reading the tree", () => {
  it("reads groups inside groups, and says which object was dropped and why", () => {
    const { drawing, problems } = readDrawing({
      objects: [{ kind: "group", name: "badge", children: [{ kind: "ellipse", name: "disc" }, { kind: "video" }] }, 3],
    });
    expect(drawing.objects).toHaveLength(1);
    expect(drawing.objects[0]?.kind === "group" && drawing.objects[0].children.map((child) => child.name)).toEqual(["disc"]);
    expect(problems).toEqual(['badge object 2: unknown kind "video"', "top-level object 2: an object must be an object"]);
  });

  it("stops nesting groups at the depth limit", () => {
    const nested = Array.from({ length: MAX_DEPTH + 2 }).reduce<Record<string, unknown>>(
      (inner, _unused, index) => ({ kind: "group", name: `g${index}`, children: [inner] }),
      {
        kind: "rect",
        name: "core",
      },
    );
    const { problems } = readDrawing({ objects: [nested] });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/nest at most/);
  });

  it("keeps at most the object limit across the whole tree, and says so once", () => {
    const { drawing, problems } = readDrawing({
      objects: [
        { kind: "group", name: "all", children: Array.from({ length: MAX_OBJECTS + 10 }, () => ({ kind: "rect" })) },
        { kind: "rect", name: "late" },
      ],
    });
    const children = drawing.objects[0]?.kind === "group" ? drawing.objects[0].children.length : 0;
    expect(children + drawing.objects.length).toBe(MAX_OBJECTS);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/object limit/);
  });
});
