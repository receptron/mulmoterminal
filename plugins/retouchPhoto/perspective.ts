import type { QuarterTurn } from "./geometry.js";

const RGBA_STRIDE = 4;
const PERCENT = 100;
const QUARTER = 90;
// At ±100 the narrowed edge of the source is pulled in by this share of the frame on each side.
const MAX_INSET = 0.3;

/** Keystone correction in the turned frame: vertical widens the top (+) or the bottom (-), horizontal the left (+) or the right (-). */
export interface Perspective {
  vertical: number;
  horizontal: number;
}

export const hasPerspective = (perspective: Perspective): boolean => perspective.vertical !== 0 || perspective.horizontal !== 0;

type Point = readonly [number, number];
/** Corners in order top-left, top-right, bottom-right, bottom-left, in shares of the frame (0..1). */
type Quad = readonly [Point, Point, Point, Point];

/** The part of the source that is stretched to fill the frame: the edge being widened is the one pulled in. */
export function sourceQuad({ vertical, horizontal }: Perspective): Quad {
  const top = Math.max(0, vertical / PERCENT) * MAX_INSET;
  const bottom = Math.max(0, -vertical / PERCENT) * MAX_INSET;
  const left = Math.max(0, horizontal / PERCENT) * MAX_INSET;
  const right = Math.max(0, -horizontal / PERCENT) * MAX_INSET;
  // Each corner is pulled in along the edge being narrowed: x by the top/bottom inset, y by the left/right one.
  return [
    [top / 2, left / 2],
    [1 - top / 2, right / 2],
    [1 - bottom / 2, 1 - right / 2],
    [bottom / 2, 1 - left / 2],
  ];
}

/** The projective map from the unit square onto `quad` (corner order as `Quad`), so straight lines stay straight. */
export function squareToQuad([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]: Quad): (u: number, v: number) => Point {
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;
  const denominator = dx1 * dy2 - dx2 * dy1;
  const g = denominator === 0 ? 0 : (dx3 * dy2 - dx2 * dy3) / denominator;
  const h = denominator === 0 ? 0 : (dx1 * dy3 - dx3 * dy1) / denominator;
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + h * x3;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + h * y3;
  return (u, v) => {
    const w = g * u + h * v + 1;
    return [(a * u + b * v + x0) / w, (d * u + e * v + y0) / w];
  };
}

/** The same correction after the frame turns a quarter clockwise (1) or anticlockwise (-1), so it keeps acting on the same edges. */
export function turnPerspective({ vertical, horizontal }: Perspective, direction: 1 | -1): Perspective {
  return direction === 1 ? { vertical: horizontal, horizontal: -vertical + 0 } : { vertical: -horizontal + 0, horizontal: vertical };
}

/** Where pixel (x, y) of a `width` x `height` frame lands once the frame turns clockwise by `rotate`. */
function turnedPosition(x: number, y: number, width: number, height: number, rotate: QuarterTurn): Point {
  if (rotate === QUARTER) return [height - 1 - y, x];
  if (rotate === 2 * QUARTER) return [width - 1 - x, height - 1 - y];
  if (rotate === 3 * QUARTER) return [y, width - 1 - x];
  return [x, y];
}

/** RGBA pixels turned clockwise by `rotate`, as a new buffer with the turned size. */
export function turnPixels(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  rotate: QuarterTurn,
): { data: Uint8ClampedArray; width: number; height: number } {
  if (rotate === 0) return { data: new Uint8ClampedArray(source), width, height };
  const sideways = rotate % (2 * QUARTER) !== 0;
  const turnedWidth = sideways ? height : width;
  const turnedHeight = sideways ? width : height;
  const data = new Uint8ClampedArray(source.length);
  // Whole pixels at a time: a 32-bit view moves the four channels together, which is what a turn does.
  const from = new Uint32Array(new Uint8ClampedArray(source).buffer);
  const to = new Uint32Array(data.buffer);
  // Indexed loops on purpose: this visits every pixel of a full-resolution photo.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [toX, toY] = turnedPosition(x, y, width, height, rotate);
      to[toY * turnedWidth + toX] = from[y * width + x] ?? 0;
    }
  }
  return { data, width: turnedWidth, height: turnedHeight };
}

/** `source` keystone-corrected into a buffer of the same size: each pixel samples its spot in the source quad, bilinearly. */
export function correctPerspective(source: Uint8ClampedArray, width: number, height: number, perspective: Perspective): Uint8ClampedArray<ArrayBuffer> {
  const target = new Uint8ClampedArray(source.length);
  const toSource = squareToQuad(sourceQuad(perspective));
  const at = (x: number, y: number, channel: number) => source[(Math.min(height - 1, y) * width + Math.min(width - 1, x)) * RGBA_STRIDE + channel] ?? 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [u, v] = toSource((x + 0.5) / width, (y + 0.5) / height);
      const sourceX = Math.min(width - 1, Math.max(0, u * width - 0.5));
      const sourceY = Math.min(height - 1, Math.max(0, v * height - 0.5));
      const left = Math.floor(sourceX);
      const top = Math.floor(sourceY);
      const across = sourceX - left;
      const down = sourceY - top;
      const offset = (y * width + x) * RGBA_STRIDE;
      for (let channel = 0; channel < RGBA_STRIDE; channel += 1) {
        const upper = at(left, top, channel) * (1 - across) + at(left + 1, top, channel) * across;
        const lower = at(left, top + 1, channel) * (1 - across) + at(left + 1, top + 1, channel) * across;
        target[offset + channel] = upper * (1 - down) + lower * down;
      }
    }
  }
  return target;
}
