import { describe, it, expect } from "vitest";
import { allObjects, MAX_OBJECTS, readDrawing, type Drawing } from "../../../plugins/drawVector/drawing";
import { duplicateAtPath, removeAtPaths, treeRows, type TreePath } from "../../../plugins/drawVector/tree";
import type { VectorObject } from "../../../plugins/drawVector/objects";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";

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
    { kind: "rect", name: "top", locked: true },
  ],
}).drawing;
const names = (from: Drawing = drawing) => allObjects(from.objects).map((object) => object.name);

describe("removeAtPaths", () => {
  it("removes each object named, at any depth, in one go", () => {
    expect(names(removeAtPaths(drawing, [[0], [1, 1]]))).toEqual(["badge", "disc", "top"]);
  });

  it("takes a group's children with it, and ignores a path inside a group that goes", () => {
    expect(names(removeAtPaths(drawing, [[1, 0], [1]]))).toEqual(["back", "top"]);
  });

  // Removed before its own child, the group would let the next group slide into its place, and the child's path would
  // then name a child of that one.
  it("never removes from the group that takes a removed group's place", () => {
    const two = readDrawing({
      objects: [
        { kind: "group", name: "g1", children: [{ kind: "rect", name: "a" }] },
        { kind: "group", name: "g2", children: [{ kind: "rect", name: "c" }] },
      ],
    }).drawing;
    expect(names(removeAtPaths(two, [[0], [0, 0]]))).toEqual(["g2", "c"]);
  });

  it("leaves a locked object, and a path with nothing there", () => {
    expect(names(removeAtPaths(drawing, [[2], [7], [1, 5]]))).toEqual(names());
  });

  // Against the plainest rule there is: an object goes when it, or a group above it, was named and is not locked.
  it("agrees with a model over generated trees and selections", () => {
    const SEED = 3784;
    const random = seededRandom(SEED);
    let checked = 0;
    Array.from({ length: 300 }).forEach((_unused, run) => {
      const tree = readDrawing({ objects: generatedObjects(random, `t${run}`, 0) }).drawing;
      const rows = treeRows(tree.objects);
      const chosen = rows.filter(() => random.below(4) === 0).map((row) => row.path);
      const expected = rows.filter((row) => !modelRemoves(rows, chosen, row.path)).map((row) => row.object.name);
      const kept = treeRows(removeAtPaths(tree, chosen).objects).map((row) => row.object.name);
      expect(kept.sort()).toEqual(expected.sort());
      checked += 1;
    });
    expect(checked).toBe(300);
  });
});

type Row = ReturnType<typeof treeRows>[number];

const startsWith = (path: TreePath, prefix: TreePath): boolean => prefix.length <= path.length && prefix.every((step, at) => step === path[at]);
const sameAs = (a: TreePath, b: TreePath): boolean => a.length === b.length && startsWith(a, b);

/** The model: `path` goes when a chosen, unlocked object is at it or above it. */
function modelRemoves(rows: readonly Row[], chosen: readonly TreePath[], path: TreePath): boolean {
  const unlockedChoice = (pick: TreePath): boolean => rows.find((row) => sameAs(row.path, pick))?.object.locked !== true;
  return chosen.some((pick) => unlockedChoice(pick) && startsWith(path, pick));
}

function generatedObjects(random: SeededRandom, prefix: string, depth: number): unknown[] {
  return Array.from({ length: 1 + random.below(4) }).map((_unused, index) => {
    const name = `${prefix}-${index}`;
    const locked = random.below(5) === 0 ? { locked: true } : {};
    if (depth < 2 && random.below(3) === 0) return { kind: "group", name, ...locked, children: generatedObjects(random, name, depth + 1) };
    return { kind: "rect", name, ...locked };
  });
}

describe("duplicateAtPath", () => {
  it("puts a copy just above the original, numbered apart, and gives its path", () => {
    const copied = duplicateAtPath(drawing, [0]);
    expect(copied.path).toEqual([1]);
    expect(copied.drawing.objects.map((object) => object.name)).toEqual(["back", "back 2", "badge", "top"]);
  });

  it("copies a group whole, every name inside it numbered too", () => {
    const copied = duplicateAtPath(drawing, [1]);
    const group: VectorObject | undefined = copied.drawing.objects[2];
    expect(group?.name).toBe("badge 2");
    expect(group?.kind === "group" ? group.children.map((child) => child.name) : []).toEqual(["disc 2", "label 2"]);
  });

  it("copies inside a group", () => {
    const copied = duplicateAtPath(drawing, [1, 0]);
    expect(copied.path).toEqual([1, 1]);
    expect(names(copied.drawing)).toEqual(["back", "badge", "disc", "disc 2", "label", "top"]);
  });

  it("does nothing for a path with nothing there", () => {
    expect(duplicateAtPath(drawing, [9]).drawing).toBe(drawing);
    expect(duplicateAtPath(drawing, []).drawing).toBe(drawing);
  });

  // Read again past the limit, the drawing would lose its last objects, and the copy's path could name nothing.
  describe("at the object limit", () => {
    const rects = (count: number) => Array.from({ length: count }, (_unused, at) => ({ kind: "rect", name: `r${at}` }));
    const filled = (count: number, extra: unknown[] = []) => readDrawing({ objects: [...rects(count), ...extra] }).drawing;

    it.each([0, MAX_OBJECTS - 1])("refuses to copy object %i of a full drawing", (index) => {
      const full = filled(MAX_OBJECTS);
      expect(duplicateAtPath(full, [index])).toEqual({ drawing: full, path: [index] });
    });

    it("refuses a group whose copy would not fit whole", () => {
      const nearlyFull = filled(MAX_OBJECTS - 4, [{ kind: "group", name: "g", children: [{ kind: "rect" }, { kind: "rect" }] }]);
      expect(allObjects(nearlyFull.objects)).toHaveLength(MAX_OBJECTS - 1);
      expect(duplicateAtPath(nearlyFull, [MAX_OBJECTS - 4]).drawing).toBe(nearlyFull);
    });

    it("copies the object that brings the drawing exactly to the limit", () => {
      const copied = duplicateAtPath(filled(MAX_OBJECTS - 1), [0]);
      expect(allObjects(copied.drawing.objects)).toHaveLength(MAX_OBJECTS);
      expect(copied.drawing.objects[1]?.name).toBe("r0 2");
      expect(copied.drawing.objects.at(-1)?.name).toBe(`r${MAX_OBJECTS - 2}`);
    });
  });
});
