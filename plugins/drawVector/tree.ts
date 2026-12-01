import { allObjects, freeName, readDrawing, type Drawing } from "./drawing.js";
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
  const objects = parentPath.length === 0 ? swapped : replacedAt(drawing.objects, parentPath, (group) => ({ ...group, children: swapped }));
  return { drawing: readDrawing({ ...drawing, objects }).drawing, path: [...parentPath, index + direction] };
}

/** The list's rows, top first at every level, each group followed by its children one level deeper. */
export function treeRows(objects: readonly VectorObject[], parent: TreePath = []): TreeRow[] {
  return objects
    .map((object, index) => ({ object, path: [...parent, index] }))
    .reverse()
    .flatMap(({ object, path }) => [{ path, depth: parent.length, object }, ...(object.kind === "group" ? treeRows(object.children, path) : [])]);
}
