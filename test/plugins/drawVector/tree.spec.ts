import { describe, it, expect } from "vitest";
import { allObjects, readDrawing } from "../../../plugins/drawVector/drawing";
import { changeAtPath, moveAtPath, objectAtPath, samePath, treeRows } from "../../../plugins/drawVector/tree";

const drawing = readDrawing({
  objects: [
    { kind: "rect", name: "back" },
    {
      kind: "group",
      name: "badge",
      children: [
        { kind: "ellipse", name: "disc" },
        { kind: "text", name: "label" },
      ],
    },
    { kind: "rect", name: "top" },
  ],
}).drawing;
const names = (objects = drawing.objects) => allObjects(objects).map((object) => object.name);

describe("objectAtPath and samePath", () => {
  it("finds an object by its place in the tree, and nothing for a place that is not there", () => {
    expect(objectAtPath(drawing.objects, [1, 1])?.name).toBe("label");
    expect(objectAtPath(drawing.objects, [2])?.name).toBe("top");
    expect(objectAtPath(drawing.objects, [0, 0])).toBeUndefined();
    expect(objectAtPath(drawing.objects, [7])).toBeUndefined();
    expect(objectAtPath(drawing.objects, [])).toBeUndefined();
    expect(samePath([1, 0], [1, 0])).toBe(true);
    expect(samePath([1], [1, 0])).toBe(false);
  });
});

describe("treeRows", () => {
  it("lists the top first at every level, each group followed by its children one level deeper", () => {
    expect(treeRows(drawing.objects).map((row) => [row.object.name, row.depth, row.path])).toEqual([
      ["top", 0, [2]],
      ["badge", 0, [1]],
      ["label", 1, [1, 1]],
      ["disc", 1, [1, 0]],
      ["back", 0, [0]],
    ]);
  });
});

describe("changeAtPath", () => {
  it("changes an object inside a group and reads the document again", () => {
    const changed = changeAtPath(drawing, [1, 0], { fill: "#F00", opacity: 400 });
    expect(objectAtPath(changed.objects, [1, 0])).toMatchObject({ fill: "#ff0000", opacity: 100 });
    expect(changeAtPath(drawing, [5, 5], { fill: "#f00" })).toBe(drawing);
  });

  it("numbers a new name another object has, and never renames that other object", () => {
    expect(names(changeAtPath(drawing, [2], { name: "disc" }).objects)).toEqual(["back", "badge", "disc", "label", "disc 2"]);
    expect(names(changeAtPath(drawing, [0], { name: " top " }).objects)).toEqual(["top 2", "badge", "disc", "label", "top"]);
    expect(names(changeAtPath(drawing, [0], { name: "  " }).objects)[0]).toBe("rect");
    // Its own name is not taken by itself: "renaming" to it changes nothing.
    expect(names(changeAtPath(drawing, [1, 0], { name: "disc" }).objects)).toEqual(names());
  });
});

describe("moveAtPath", () => {
  it("moves an object one place among its siblings, and stays put at either end", () => {
    const up = moveAtPath(drawing, [1, 0], 1);
    expect(up.path).toEqual([1, 1]);
    expect(names(up.drawing.objects)).toEqual(["back", "badge", "label", "disc", "top"]);
    const down = moveAtPath(drawing, [2], -1);
    expect(down.path).toEqual([1]);
    expect(names(down.drawing.objects)).toEqual(["back", "top", "badge", "disc", "label"]);
    expect(moveAtPath(drawing, [2], 1)).toEqual({ drawing, path: [2] });
    expect(moveAtPath(drawing, [1, 0], -1)).toEqual({ drawing, path: [1, 0] });
    expect(moveAtPath(drawing, [0, 0], 1)).toEqual({ drawing, path: [0, 0] });
  });
});
