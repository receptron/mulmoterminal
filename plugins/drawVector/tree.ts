import { allObjects, freeName, MAX_OBJECTS, readDrawing, uniqueNames, type Drawing } from "./drawing.js";
import { MAX_NAME_LENGTH, type VectorObject } from "./objects.js";

// Objects addressed by where they are in the tree: [2, 0] is the first child of the third top-level object
// (both bottom first, as the document keeps them). The list, the paint controls and renaming work through these.

export type TreePath = readonly number[];

export interface TreeRow {
  path: TreePath;
  depth: number;
  object: VectorObject;
}

export const samePath = (a: TreePath, b: TreePath): boolean => a.length === b.length && a.every((step, index) => step === b[index]);

/** The object at `path`, or undefined when nothing is there. */
export function objectAtPath(objects: readonly VectorObject[], path: TreePath): VectorObject | undefined {
  const [first, ...rest] = path;
  const object = first === undefined ? undefined : objects[first];
  if (!object || rest.length === 0) return object;
  return object.kind === "group" ? objectAtPath(object.children, rest) : undefined;
}

/** The objects with the one at `path` replaced by `replace`'s result: raw, to be read again. */
function replacedAt(objects: readonly VectorObject[], path: TreePath, replace: (object: VectorObject) => unknown): unknown[] {
  const [first, ...rest] = path;
  return objects.map((object, index) => {
    if (index !== first) return object;
    if (rest.length === 0) return replace(object);
    return object.kind === "group" ? { ...object, children: replacedAt(object.children, rest, replace) } : object;
  });
}

/** The object at `path` with `changes` laid over it, read again. A new name another object has is numbered; no other
 *  object is ever renamed. */
export function changeAtPath(drawing: Drawing, path: TreePath, changes: Record<string, unknown>): Drawing {
  const target = objectAtPath(drawing.objects, path);
  if (!target) return drawing;
  const named =
    typeof changes.name === "string"
      ? { ...changes, name: freeName(changes.name.trim().slice(0, MAX_NAME_LENGTH) || target.kind, otherNames(drawing, target)) }
      : changes;
  return readDrawing({ ...drawing, objects: replacedAt(drawing.objects, path, (object) => ({ ...object, ...named })) }).drawing;
}

const otherNames = (drawing: Drawing, target: VectorObject): Set<string> =>
  new Set(
    allObjects(drawing.objects)
      .filter((object) => object !== target)
      .map((object) => object.name),
  );

/** The objects directly under `parentPath`: the top level for [], a group's children, or none. */
function siblingsUnder(drawing: Drawing, parentPath: TreePath): readonly VectorObject[] | undefined {
  if (parentPath.length === 0) return drawing.objects;
  const parent = objectAtPath(drawing.objects, parentPath);
  return parent?.kind === "group" ? parent.children : undefined;
}

/** The siblings of `path` with it moved one place up (`1`, towards the top of the stack) or down (`-1`); the moved
 *  object's new path, or the same document and path when it is already at that end. */
export function moveAtPath(drawing: Drawing, path: TreePath, direction: 1 | -1): { drawing: Drawing; path: TreePath } {
  const parentPath = path.slice(0, -1);
  const index = path.at(-1);
  const siblings = siblingsUnder(drawing, parentPath);
  const target = index === undefined ? undefined : siblings?.[index + direction];
  if (index === undefined || !siblings || !target) return { drawing, path };
  const moving = siblings[index];
  if (!moving) return { drawing, path };
  const swapped = [...siblings];
  swapped[index] = target;
  swapped[index + direction] = moving;
  return { drawing: withSiblings(drawing, parentPath, swapped), path: [...parentPath, index + direction] };
}

/** The drawing with the objects under `parentPath` replaced by `siblings`, read again. */
function withSiblings(drawing: Drawing, parentPath: TreePath, siblings: readonly VectorObject[]): Drawing {
  const objects = parentPath.length === 0 ? siblings : replacedAt(drawing.objects, parentPath, (group) => ({ ...group, children: siblings }));
  return readDrawing({ ...drawing, objects }).drawing;
}

/** Later in the document first, at any depth, a group's children before the group: removing one then never moves
 *  another that is still to go, and a path inside a group that goes is gone before the group. */
const laterFirst = (a: TreePath, b: TreePath): number => {
  const step = Array.from({ length: Math.max(a.length, b.length) }, (_unused, index) => index).find((index) => a[index] !== b[index]);
  // A step one path does not have is a group's own place, which sorts after everything inside it.
  return step === undefined ? 0 : (b[step] ?? -1) - (a[step] ?? -1);
};

function removeOne(drawing: Drawing, path: TreePath): Drawing {
  const parentPath = path.slice(0, -1);
  const index = path.at(-1);
  const siblings = siblingsUnder(drawing, parentPath);
  if (index === undefined || !siblings?.[index]) return drawing;
  return withSiblings(
    drawing,
    parentPath,
    siblings.filter((_object, at) => at !== index),
  );
}

/** The drawing without the objects at `paths`. A locked object stays, and an object inside a group that goes goes with it. */
export function removeAtPaths(drawing: Drawing, paths: readonly TreePath[]): Drawing {
  const unlocked = paths.filter((path) => {
    const object = objectAtPath(drawing.objects, path);
    return object !== undefined && object.locked !== true;
  });
  return [...unlocked].sort(laterFirst).reduce(removeOne, drawing);
}

/** A copy of the object at `path` just above it in its stack, every name in it numbered apart from the drawing's; the
 *  copy's path, or the same drawing and path when nothing is there or the copy would take the drawing past its limit
 *  (read again, it would drop the objects past the limit instead). */
export function duplicateAtPath(drawing: Drawing, path: TreePath): { drawing: Drawing; path: TreePath } {
  const parentPath = path.slice(0, -1);
  const index = path.at(-1);
  const siblings = siblingsUnder(drawing, parentPath);
  const original = index === undefined ? undefined : siblings?.[index];
  if (index === undefined || !siblings || !original) return { drawing, path };
  if (allObjects(drawing.objects).length + allObjects([original]).length > MAX_OBJECTS) return { drawing, path };
  const [copy] = uniqueNames([original], new Set(allObjects(drawing.objects).map((object) => object.name)));
  if (!copy) return { drawing, path };
  const placed = [...siblings.slice(0, index + 1), copy, ...siblings.slice(index + 1)];
  return { drawing: withSiblings(drawing, parentPath, placed), path: [...parentPath, index + 1] };
}

/** The list's rows, top first at every level, each group followed by its children one level deeper. */
export function treeRows(objects: readonly VectorObject[], parent: TreePath = []): TreeRow[] {
  return objects
    .map((object, index) => ({ object, path: [...parent, index] }))
    .reverse()
    .flatMap(({ object, path }) => [{ path, depth: parent.length, object }, ...(object.kind === "group" ? treeRows(object.children, path) : [])]);
}
