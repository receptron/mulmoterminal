import type { Drawing } from "./drawing.js";
import type { PathPoint, Point, PolygonObject, Stroke, TextObject, VectorObject } from "./objects.js";

// The drawing as an SVG document. The card shows this string as an image and the SVG export saves it,
// so the two cannot differ. Every value comes from the normalised document (numbers finite, colours
// validated), and text is escaped, so nothing the agent wrote can become markup.

const PERCENT = 100;
const DECIMALS = 1000;
const FULL_TURN = Math.PI * 2;
const QUARTER_TURN = Math.PI / 2;
/** Line spacing of multi-line text, as a multiple of its size. */
export const TEXT_LINE_HEIGHT = 1.2;

const XML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
export const escapeXml = (text: string): string => text.replace(/[&<>"']/g, (character) => XML_ESCAPES[character] ?? character);

/** A number short enough for markup: three decimals at most, no "-0". */
export const formatNumber = (value: number): string => String(Math.round(value * DECIMALS) / DECIMALS + 0);

/** The value of one attribute; undefined leaves the attribute out. */
type AttributeValue = string | number | undefined;

const attributes = (pairs: Record<string, AttributeValue>): string =>
  Object.entries(pairs)
    .filter((pair): pair is [string, string | number] => pair[1] !== undefined)
    .map(([key, value]) => ` ${key}="${escapeXml(typeof value === "number" ? formatNumber(value) : value)}"`)
    .join("");

/** Where the object sits and how it turns and scales about that point; nothing for the parts that change nothing. */
export function transformOf(object: VectorObject): string | undefined {
  const parts = [
    object.x !== 0 || object.y !== 0 ? `translate(${formatNumber(object.x)} ${formatNumber(object.y)})` : "",
    object.rotation !== 0 ? `rotate(${formatNumber(object.rotation)})` : "",
    object.scaleX !== 1 || object.scaleY !== 1 ? `scale(${formatNumber(object.scaleX)} ${formatNumber(object.scaleY)})` : "",
  ].filter((part) => part !== "");
  return parts.length > 0 ? parts.join(" ") : undefined;
}

function strokeAttributes(stroke: Stroke | null): Record<string, AttributeValue> {
  if (!stroke) return { stroke: "none" };
  return {
    stroke: stroke.colour,
    "stroke-width": stroke.width,
    "stroke-dasharray": stroke.dash?.map(formatNumber).join(" "),
    "stroke-linecap": stroke.cap === "butt" ? undefined : stroke.cap,
    "stroke-linejoin": stroke.join === "miter" ? undefined : stroke.join,
  };
}

const paintAttributes = (object: { fill: string | null; stroke: Stroke | null }) => ({ fill: object.fill ?? "none", ...strokeAttributes(object.stroke) });

/** The corners of a polygon (or a star's outer and inner corners), the first straight up from the centre. */
export function polygonPoints(polygon: Pick<PolygonObject, "sides" | "radius" | "inner">): Point[] {
  const corners = polygon.inner === undefined ? polygon.sides : polygon.sides * 2;
  return Array.from({ length: corners }, (_unused, index) => {
    const angle = (index / corners) * FULL_TURN - QUARTER_TURN;
    const radius = polygon.inner !== undefined && index % 2 === 1 ? polygon.radius * polygon.inner : polygon.radius;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
}

const at = (point: Point): string => `${formatNumber(point.x)} ${formatNumber(point.y)}`;
const offset = (point: Point, by: Point | undefined): Point => (by ? { x: point.x + by.x, y: point.y + by.y } : point);

/** The segment from `from` to `to`: a curve when either end has a handle on that side, else a straight line. */
const segment = (from: PathPoint, to: PathPoint): string =>
  from.out || to.in ? `C ${at(offset(from, from.out))} ${at(offset(to, to.in))} ${at(to)}` : `L ${at(to)}`;

/** A path's outline as SVG path data. */
export function pathData(points: readonly PathPoint[], closed: boolean): string {
  const [first] = points;
  if (!first) return "";
  const segments = points.slice(1).map((point, index) => segment(points[index] ?? first, point));
  const last = points.at(-1) ?? first;
  const closing = closed && points.length > 1 ? [segment(last, first), "Z"] : [];
  return [`M ${at(first)}`, ...segments, ...closing].join(" ");
}

function textElement(text: TextObject, common: string): string {
  const lines = text.text.split("\n");
  const spans = lines
    .map((line, index) => `<tspan${attributes({ x: 0, dy: index === 0 ? undefined : text.size * TEXT_LINE_HEIGHT })}>${escapeXml(line)}</tspan>`)
    .join("");
  const font = attributes({ "font-family": text.font, "font-size": text.size, "font-weight": text.weight, "text-anchor": text.align });
  return `<text${common}${font}${attributes(paintAttributes(text))}>${spans}</text>`;
}

function shapeElement(object: Exclude<VectorObject, TextObject | { kind: "group" }>, common: string): string {
  const paint = attributes(paintAttributes(object));
  if (object.kind === "rect") {
    const corner = object.radius > 0 ? object.radius : undefined;
    return `<rect${common}${attributes({ x: -object.width / 2, y: -object.height / 2, width: object.width, height: object.height, rx: corner })}${paint}/>`;
  }
  if (object.kind === "ellipse") return `<ellipse${common}${attributes({ rx: object.rx, ry: object.ry })}${paint}/>`;
  if (object.kind === "line") return `<line${common}${attributes({ x1: object.x1, y1: object.y1, x2: object.x2, y2: object.y2 })}${paint}/>`;
  if (object.kind === "polygon") return `<polygon${common}${attributes({ points: polygonPoints(object).map(at).join(" ") })}${paint}/>`;
  return `<path${common}${attributes({ d: pathData(object.points, object.closed) })}${paint}/>`;
}

/** One object and, for a group, everything in it; a hidden object is left out. */
export function objectElement(object: VectorObject): string {
  if (!object.visible) return "";
  const common = placementAttributes(object);
  if (object.kind === "group") return `<g${common}>${object.children.map(objectElement).join("")}</g>`;
  if (object.kind === "text") return textElement(object, common);
  return shapeElement(object, common);
}

/** A standalone SVG file of the drawing's view box and background, around `body` (its objects as markup). */
export function svgDocument(drawing: Drawing, body: string): string {
  const size = attributes({ width: drawing.width, height: drawing.height, viewBox: `0 0 ${formatNumber(drawing.width)} ${formatNumber(drawing.height)}` });
  const background = drawing.background === null ? "" : `<rect${attributes({ width: drawing.width, height: drawing.height, fill: drawing.background })}/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg"${size}>${background}${body}</svg>`;
}

/** The whole drawing as a standalone SVG file. */
export const toSvg = (drawing: Drawing): string => svgDocument(drawing, drawing.objects.map(objectElement).join(""));

/** An object's own placement and opacity as attributes, for wrapping its children or a stand-in in a `<g>`. */
export const placementAttributes = (object: VectorObject): string =>
  attributes({ transform: transformOf(object), opacity: object.opacity === PERCENT ? undefined : object.opacity / PERCENT });

/** Attributes from name / value pairs, values escaped and numbers shortened; an undefined value is left out. */
export const markupAttributes = (pairs: Record<string, AttributeValue>): string => attributes(pairs);
