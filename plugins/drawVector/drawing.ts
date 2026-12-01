import { isRecord } from "../../common/isRecord.js";
import { normalizeColour } from "../composeLayers/colour.js";
import { MAX_NAME_LENGTH, readObjects, type VectorObject } from "./objects.js";

// The whole document: a view box (0 0 width height), a background, and the objects bottom first.

export const MAX_VIEW_BOX = 8192;
export const DEFAULT_VIEW_BOX = 512;
export const MAX_OBJECTS = 300;
export const MAX_TITLE_LENGTH = 80;

export interface Drawing {
  title?: string;
  width: number;
  height: number;
  /** null is transparent. */
  background: string | null;
  objects: VectorObject[];
}

export interface DrawingRead {
  drawing: Drawing;
  /** What was dropped, said to the agent so it can fix the call. */
  problems: string[];
}

const viewBoxSide = (raw: unknown): number => (typeof raw === "number" && Number.isFinite(raw) ? Math.min(MAX_VIEW_BOX, Math.max(1, raw)) : DEFAULT_VIEW_BOX);

/** `name` if no object has it yet, else the first of "name 2", "name 3"… that is free, kept within the name length. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  const numbered = (index: number) => `${name.slice(0, MAX_NAME_LENGTH - String(index).length - 1)} ${index}`;
  const free = Array.from({ length: taken.size + 1 }, (_unused, index) => numbered(index + 2)).find((candidate) => !taken.has(candidate));
  return free ?? name;
}

/** Every object named apart from every other in the whole tree, in document order: the first keeps its own name. */
export function uniqueNames(objects: readonly VectorObject[], taken = new Set<string>()): VectorObject[] {
  return objects.map((object) => {
    const name = freeName(object.name, taken);
    taken.add(name);
    const named = name === object.name ? object : { ...object, name };
    return named.kind === "group" ? { ...named, children: uniqueNames(named.children, taken) } : named;
  });
}

/** Any input to a drawable document, and what had to be left out of it. */
export function readDrawing(raw: unknown): DrawingRead {
  const source = isRecord(raw) ? raw : {};
  const title = typeof source.title === "string" ? source.title.trim().slice(0, MAX_TITLE_LENGTH) : "";
  const budget = { objectsLeft: MAX_OBJECTS, problems: [] };
  const objects = uniqueNames(readObjects(source.objects, budget, 0, "top-level"));
  const drawing: Drawing = {
    ...(title ? { title } : {}),
    width: viewBoxSide(source.width),
    height: viewBoxSide(source.height),
    background: normalizeColour(source.background),
    objects,
  };
  return { drawing, problems: budget.problems };
}

/** A stored document exactly as `readDrawing` writes it: nothing to clamp, drop or rename. */
export function isDrawing(value: unknown): value is Drawing {
  if (!isRecord(value)) return false;
  const read = readDrawing(value);
  return read.problems.length === 0 && JSON.stringify(read.drawing) === JSON.stringify(value);
}

/** Every object in the tree, depth first, each after the group that holds it. */
export const allObjects = (objects: readonly VectorObject[]): VectorObject[] =>
  objects.flatMap((object) => (object.kind === "group" ? [object, ...allObjects(object.children)] : [object]));
