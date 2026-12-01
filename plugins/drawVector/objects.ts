import { isRecord } from "../../common/isRecord.js";
import { normalizeColour } from "../composeLayers/colour.js";
import { normalizeRotation } from "../composeLayers/layers.js";

// A drawing's objects as data. Every object sits at its (x, y) and turns and scales about that point; a
// rectangle, an ellipse and a polygon are centred there, and a path's points, a line's ends and a group's
// children are in the object's own coordinates. Normalising clamps, fills in and drops, so the card,
// the SVG and the handles only ever see complete objects.

export const OBJECT_KINDS = ["path", "rect", "ellipse", "line", "polygon", "text", "group"] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];
export const LINE_CAPS = ["butt", "round", "square"] as const;
export const LINE_JOINS = ["miter", "round", "bevel"] as const;
export const TEXT_ANCHORS = ["start", "middle", "end"] as const;
export const FONT_FAMILIES = ["sans-serif", "serif", "monospace"] as const;

/** The furthest a coordinate or a size may reach, in view-box units. */
export const MAX_COORDINATE = 100_000;
export const MAX_NAME_LENGTH = 40;
export const MAX_TEXT_LENGTH = 2000;
export const MAX_POINTS = 500;
export const MAX_DASHES = 8;
export const MIN_SIDES = 3;
export const MAX_SIDES = 32;
export const MAX_SCALE = 100;
export const FULL_OPACITY = 100;
const MIN_SCALE = 0.01;
const DEFAULT_STROKE_WIDTH = 2;
const MAX_STROKE_WIDTH = 1000;
const DEFAULT_FONT_SIZE = 24;
const MAX_FONT_SIZE = 2000;
const DEFAULT_WEIGHT = 400;
const MIN_WEIGHT = 100;
const MAX_WEIGHT = 900;
const WEIGHT_STEP = 100;
const DEFAULT_SIZE = 100;
const DEFAULT_SIDES = 6;
const BLACK = "#000000";

export interface Point {
  x: number;
  y: number;
}

export interface Stroke {
  colour: string;
  width: number;
  /** Dash and gap lengths; absent for a solid line. */
  dash?: number[];
  cap: (typeof LINE_CAPS)[number];
  join: (typeof LINE_JOINS)[number];
}

interface Base {
  name: string;
  x: number;
  y: number;
  /** Degrees clockwise, in (-180, 180]. */
  rotation: number;
  scaleX: number;
  scaleY: number;
  /** 0..100 percent. */
  opacity: number;
  visible: boolean;
  /** Held still on the card. Written only when true. */
  locked?: true;
}

interface Painted {
  fill: string | null;
  stroke: Stroke | null;
}

/** A path point; its handles are offsets from it, so moving the point carries them along. */
export interface PathPoint extends Point {
  in?: Point;
  out?: Point;
}

export interface PathObject extends Base, Painted {
  kind: "path";
  points: PathPoint[];
  closed: boolean;
}

export interface RectObject extends Base, Painted {
  kind: "rect";
  width: number;
  height: number;
  radius: number;
}

export interface EllipseObject extends Base, Painted {
  kind: "ellipse";
  rx: number;
  ry: number;
}

export interface LineObject extends Base, Painted {
  kind: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PolygonObject extends Base, Painted {
  kind: "polygon";
  sides: number;
  radius: number;
  /** A star: the inner corners' distance as a share (0..1) of the radius. Absent for a plain polygon. */
  inner?: number;
}

export interface TextObject extends Base, Painted {
  kind: "text";
  text: string;
  font: (typeof FONT_FAMILIES)[number];
  size: number;
  weight: number;
  align: (typeof TEXT_ANCHORS)[number];
}

export interface GroupObject extends Base {
  kind: "group";
  children: VectorObject[];
}

export type VectorObject = PathObject | RectObject | EllipseObject | LineObject | PolygonObject | TextObject | GroupObject;

/** How many more objects may be read, and how deep groups may still go: shared across one document's tree. */
export interface ReadBudget {
  objectsLeft: number;
  problems: string[];
}

export const MAX_DEPTH = 8;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
// Every number is read through here, so -0 (which arithmetic through a turn or a mirror makes) is stored as 0:
// it prints as 0 but is not equal to 0 everywhere, and the stored document must read back exactly.
const numberIn = (raw: unknown, min: number, max: number, fallback: number): number =>
  typeof raw === "number" && Number.isFinite(raw) ? clamp(raw, min, max) + 0 : fallback;
const coordinate = (raw: unknown, fallback = 0): number => numberIn(raw, -MAX_COORDINATE, MAX_COORDINATE, fallback);
const size = (raw: unknown, fallback: number): number => numberIn(raw, 0, MAX_COORDINATE, fallback);
const oneOf = <T extends string>(choices: readonly T[], raw: unknown, fallback: T): T => choices.find((choice) => choice === raw) ?? fallback;

function readStroke(raw: unknown, fallback: Stroke | null): Stroke | null {
  if (raw === null) return null;
  const source = typeof raw === "string" ? { colour: raw } : raw;
  if (!isRecord(source)) return fallback;
  const colour = normalizeColour(source.colour);
  if (colour === null) return fallback;
  const dash = Array.isArray(source.dash) ? source.dash.filter((item): item is number => typeof item === "number" && Number.isFinite(item) && item > 0) : [];
  return {
    colour,
    width: numberIn(source.width, 0, MAX_STROKE_WIDTH, DEFAULT_STROKE_WIDTH),
    ...(dash.length > 0 ? { dash: dash.slice(0, MAX_DASHES).map((item) => Math.min(item, MAX_COORDINATE)) } : {}),
    cap: oneOf(LINE_CAPS, source.cap, "butt"),
    join: oneOf(LINE_JOINS, source.join, "miter"),
  };
}

const DEFAULT_STROKE: Stroke = { colour: BLACK, width: DEFAULT_STROKE_WIDTH, cap: "butt", join: "miter" };

/** Fill and stroke; `outlined` kinds (a line, an open path) have no fill and are stroked unless told otherwise. */
/** The fill: black when none is said, none when it is null or unreadable. */
function readFill(raw: unknown): string | null {
  if (raw === undefined) return BLACK;
  return normalizeColour(raw);
}

function readPaint(raw: Record<string, unknown>, outlined: boolean): Painted {
  const fill = outlined ? null : readFill(raw.fill);
  const stroke = readStroke(raw.stroke, outlined ? DEFAULT_STROKE : null);
  // Something has to show: an object with neither fill nor stroke is outlined in black.
  return { fill, stroke: fill === null && stroke === null ? DEFAULT_STROKE : stroke };
}

function readName(raw: unknown, kind: ObjectKind): string {
  const name = typeof raw === "string" ? raw.trim().slice(0, MAX_NAME_LENGTH) : "";
  return name || kind;
}

function readBase(raw: Record<string, unknown>, kind: ObjectKind): Base {
  return {
    name: readName(raw.name, kind),
    x: coordinate(raw.x),
    y: coordinate(raw.y),
    rotation: normalizeRotation(raw.rotation),
    scaleX: numberIn(raw.scaleX, MIN_SCALE, MAX_SCALE, 1),
    scaleY: numberIn(raw.scaleY, MIN_SCALE, MAX_SCALE, 1),
    opacity: numberIn(raw.opacity, 0, FULL_OPACITY, FULL_OPACITY),
    visible: raw.visible !== false,
    ...(raw.locked === true ? { locked: true } : {}),
  };
}

function readOffset(raw: unknown): Point | undefined {
  if (!isRecord(raw)) return undefined;
  return { x: coordinate(raw.x), y: coordinate(raw.y) };
}

function readPoint(raw: unknown): PathPoint | null {
  if (!isRecord(raw)) return null;
  const handleIn = readOffset(raw.in);
  const handleOut = readOffset(raw.out);
  return { x: coordinate(raw.x), y: coordinate(raw.y), ...(handleIn ? { in: handleIn } : {}), ...(handleOut ? { out: handleOut } : {}) };
}

function readPath(raw: Record<string, unknown>, base: Base, budget: ReadBudget): PathObject {
  const listed = Array.isArray(raw.points) ? raw.points : [];
  if (listed.length > MAX_POINTS) budget.problems.push(`${base.name}: only the first ${MAX_POINTS} points are kept`);
  const kept = listed.slice(0, MAX_POINTS);
  const points = kept.flatMap((item) => readPoint(item) ?? []);
  if (points.length < kept.length) budget.problems.push(`${base.name}: ${kept.length - points.length} unreadable points dropped`);
  const closed = raw.closed === true;
  return { kind: "path", ...base, ...readPaint(raw, !closed), points, closed };
}

const readRect = (raw: Record<string, unknown>, base: Base): RectObject => {
  const width = size(raw.width, DEFAULT_SIZE);
  const height = size(raw.height, DEFAULT_SIZE);
  return { kind: "rect", ...base, ...readPaint(raw, false), width, height, radius: numberIn(raw.radius, 0, Math.min(width, height) / 2, 0) };
};

const readEllipse = (raw: Record<string, unknown>, base: Base): EllipseObject => ({
  kind: "ellipse",
  ...base,
  ...readPaint(raw, false),
  rx: size(raw.rx, DEFAULT_SIZE / 2),
  ry: size(raw.ry, DEFAULT_SIZE / 2),
});

const readLine = (raw: Record<string, unknown>, base: Base): LineObject => ({
  kind: "line",
  ...base,
  ...readPaint(raw, true),
  x1: coordinate(raw.x1),
  y1: coordinate(raw.y1),
  x2: coordinate(raw.x2, DEFAULT_SIZE),
  y2: coordinate(raw.y2),
});

function readPolygon(raw: Record<string, unknown>, base: Base): PolygonObject {
  const inner = typeof raw.inner === "number" && Number.isFinite(raw.inner) ? clamp(raw.inner, 0, 1) : undefined;
  return {
    kind: "polygon",
    ...base,
    ...readPaint(raw, false),
    sides: Math.round(numberIn(raw.sides, MIN_SIDES, MAX_SIDES, DEFAULT_SIDES)),
    radius: size(raw.radius, DEFAULT_SIZE / 2),
    ...(inner === undefined ? {} : { inner }),
  };
}

const readText = (raw: Record<string, unknown>, base: Base): TextObject => ({
  kind: "text",
  ...base,
  ...readPaint(raw, false),
  text: typeof raw.text === "string" ? raw.text.slice(0, MAX_TEXT_LENGTH) : "",
  font: oneOf(FONT_FAMILIES, raw.font, "sans-serif"),
  size: numberIn(raw.size, 1, MAX_FONT_SIZE, DEFAULT_FONT_SIZE),
  weight: Math.round(numberIn(raw.weight, MIN_WEIGHT, MAX_WEIGHT, DEFAULT_WEIGHT) / WEIGHT_STEP) * WEIGHT_STEP,
  align: oneOf(TEXT_ANCHORS, raw.align, "start"),
});

type Reader = (raw: Record<string, unknown>, base: Base, budget: ReadBudget, depth: number) => VectorObject;

const READERS: Record<ObjectKind, Reader> = {
  path: readPath,
  rect: readRect,
  ellipse: readEllipse,
  line: readLine,
  polygon: readPolygon,
  text: readText,
  group: (raw, base, budget, depth) => ({ kind: "group", ...base, children: readObjects(raw.children, budget, depth + 1, base.name) }),
};

function readObject(raw: unknown, budget: ReadBudget, depth: number, where: string): VectorObject | null {
  if (!isRecord(raw)) {
    budget.problems.push(`${where}: an object must be an object`);
    return null;
  }
  const kind = OBJECT_KINDS.find((candidate) => candidate === raw.kind);
  if (!kind) {
    budget.problems.push(`${where}: unknown kind ${JSON.stringify(raw.kind)}`);
    return null;
  }
  if (kind === "group" && depth >= MAX_DEPTH) {
    budget.problems.push(`${where}: groups nest at most ${MAX_DEPTH} deep`);
    return null;
  }
  budget.objectsLeft -= 1;
  return READERS[kind](raw, readBase(raw, kind), budget, depth);
}

/** A list of objects, read in order until the document's budget runs out; what is dropped is said in `budget.problems`. */
export function readObjects(raw: unknown, budget: ReadBudget, depth: number, parent: string): VectorObject[] {
  const listed = Array.isArray(raw) ? raw : [];
  return listed.flatMap((item, index) => {
    const where = `${parent} object ${index + 1}`;
    if (budget.objectsLeft <= 0) {
      // Said once, at the first object left out; -1 marks that it has been said.
      if (budget.objectsLeft === 0) budget.problems.push(`${where} and every object after it: the object limit was reached`);
      budget.objectsLeft = -1;
      return [];
    }
    return readObject(item, budget, depth, where) ?? [];
  });
}
