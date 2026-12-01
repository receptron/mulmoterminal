import { smoothstep } from "./ramp.js";

// A painted mask's alpha: a coarse grid of cells over the finished frame, each 0 (none) to 255 (full).
// Kept as run-length text, since a stroke leaves most cells empty and the map travels in viewState
// and in the hand-back the agent reads.

const CHANNEL_MAX = 255;
const PERCENT = 100;
/** Cells along the frame's long side; the short side gets as many as keep the cells square. */
export const BRUSH_LONG_SIDE = 64;
// The widest a run's count can be written: the whole grid.
const MAX_RUN_DIGITS = String(BRUSH_LONG_SIDE * BRUSH_LONG_SIDE).length;
const RUN = new RegExp(`^(\\d{1,3})x(\\d{1,${MAX_RUN_DIGITS}})$`);
// The longest a cell's own run can be written, "255x1,": a map's text is never longer than this per cell.
const MAX_RUN_CHARS_PER_CELL = "255x1,".length;
// Dabs along a stroke are this share of the radius apart, so a fast stroke still paints a line.
const DAB_SPACING = 0.25;

export interface AlphaMap {
  columns: number;
  rows: number;
  values: Uint8Array;
}

export const BRUSH_MIN_SIZE = 1;
export const BRUSH_MAX_SIZE = 50;
export const DEFAULT_BRUSH: BrushTool = { size: 8, softness: 50, erase: false };

/** What the card paints with: radius as a percent of the frame's long side, softness as a percent of the radius. */
export interface BrushTool {
  size: number;
  softness: number;
  erase: boolean;
}

/** The grid for a frame `aspect` (width / height) wide: BRUSH_LONG_SIDE cells on its long side, square cells. */
export function brushGrid(aspect: number): { columns: number; rows: number } {
  const safe = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  if (safe >= 1) return { columns: BRUSH_LONG_SIDE, rows: Math.max(1, Math.min(BRUSH_LONG_SIDE, Math.round(BRUSH_LONG_SIDE / safe))) };
  return { columns: Math.max(1, Math.min(BRUSH_LONG_SIDE, Math.round(BRUSH_LONG_SIDE * safe))), rows: BRUSH_LONG_SIDE };
}

export const emptyAlpha = (columns: number, rows: number): AlphaMap => ({ columns, rows, values: new Uint8Array(columns * rows) });

/** The values as runs, `value` x `count`, comma separated, equal neighbours always merged: one text per map. */
export function encodeAlpha(values: Uint8Array): string {
  const runs: { value: number; count: number }[] = [];
  values.forEach((value) => {
    const last = runs.at(-1);
    if (last && last.value === value) last.count += 1;
    else runs.push({ value, count: 1 });
  });
  return runs.map((run) => `${run.value}x${run.count}`).join(",");
}

/** The values of exactly `cells` cells from their runs, or null for anything else: untrusted text from a stored card. */
export function decodeAlpha(text: unknown, cells: number): Uint8Array | null {
  if (typeof text !== "string" || text === "" || !Number.isInteger(cells) || cells < 1) return null;
  // Before splitting: an oversized text from a stored card or the agent is refused without being taken apart.
  if (text.length > cells * MAX_RUN_CHARS_PER_CELL) return null;
  const runs = text.split(",").map((run) => RUN.exec(run));
  if (runs.some((match) => match === null)) return null;
  const parsed = runs.map((match) => ({ value: Number(match?.[1]), count: Number(match?.[2]) }));
  const total = parsed.reduce((sum, run) => sum + run.count, 0);
  if (total !== cells || parsed.some((run) => run.value > CHANNEL_MAX || run.count < 1)) return null;
  const values = new Uint8Array(cells);
  parsed.reduce((offset, run) => {
    values.fill(run.value, offset, offset + run.count);
    return offset + run.count;
  }, 0);
  return values;
}

/** Where dabs land, in cell heights: a cell is `cellWidth` across, so a dab is round on screen even when the cells
 *  are not square (the photo was turned after the brush was made). */
interface Footprint {
  cellWidth: number;
  radius: number;
}

/** One dab at (x, y) in cell heights: full inside the radius's hard part, fading over its softness, added or erased IN PLACE. */
function dab(map: AlphaMap, x: number, y: number, footprint: Footprint, tool: BrushTool): void {
  const { cellWidth, radius } = footprint;
  const hardEdge = 1 - tool.softness / PERCENT;
  const fromColumn = Math.max(0, Math.floor((x - radius) / cellWidth));
  const toColumn = Math.min(map.columns - 1, Math.ceil((x + radius) / cellWidth));
  const fromRow = Math.max(0, Math.floor(y - radius));
  const toRow = Math.min(map.rows - 1, Math.ceil(y + radius));
  // Indexed loops on purpose: a stroke places many dabs per pointer move.
  for (let row = fromRow; row <= toRow; row += 1) {
    for (let column = fromColumn; column <= toColumn; column += 1) {
      const reach = 1 - smoothstep(hardEdge, 1, Math.hypot((column + 0.5) * cellWidth - x, row + 0.5 - y) / radius);
      if (reach <= 0) continue;
      const index = row * map.columns + column;
      const current = map.values[index] ?? 0;
      // Painting over a stroke keeps its strongest value, so a second pass does not harden its soft edge; erasing is its mirror.
      map.values[index] = Math.round(tool.erase ? Math.min(current, (1 - reach) * CHANNEL_MAX) : Math.max(current, reach * CHANNEL_MAX));
    }
  }
}

/** The dab's size for a map shown on a frame `aspect` (width / height) wide. Never smaller than a cell's diagonal, so
 *  the smallest brush still reaches the nearest cell's centre wherever it lands. */
function footprintFor(grid: { columns: number; rows: number }, tool: BrushTool, aspect: number): Footprint & { longSide: number } {
  const cellWidth = Number.isFinite(aspect) && aspect > 0 ? (aspect * grid.rows) / grid.columns : 1;
  const longSide = Math.max(grid.columns * cellWidth, grid.rows);
  return { cellWidth, longSide, radius: Math.max(Math.hypot(cellWidth, 1), (tool.size / PERCENT) * longSide) };
}

/** The radius a dab actually has, as a share of the frame's long side: the tool's size, or the smallest the grid allows. */
export function brushReach(grid: { columns: number; rows: number }, tool: BrushTool, aspect: number): number {
  const { radius, longSide } = footprintFor(grid, tool, aspect);
  return radius / longSide;
}

/** `map` with a stroke from `from` to `to` (fractions of the frame) painted or erased: a new map, the old one untouched.
 *  `aspect` is the frame's as shown, which differs from the grid's once the photo is turned. */
export function paintStroke(
  map: AlphaMap,
  from: readonly [number, number],
  to: readonly [number, number],
  tool: BrushTool,
  aspect = map.columns / map.rows,
): AlphaMap {
  const painted: AlphaMap = { ...map, values: new Uint8Array(map.values) };
  const footprint = footprintFor(map, tool, aspect);
  const across = map.columns * footprint.cellWidth;
  const [startX, startY] = [from[0] * across, from[1] * map.rows];
  const [endX, endY] = [to[0] * across, to[1] * map.rows];
  const steps = Math.max(1, Math.ceil(Math.hypot(endX - startX, endY - startY) / (footprint.radius * DAB_SPACING)));
  Array.from({ length: steps + 1 }, (_unused, step) => step / steps).forEach((t) => {
    dab(painted, startX + (endX - startX) * t, startY + (endY - startY) * t, footprint, tool);
  });
  return painted;
}

/** The map's weight (0..1) at (x, y) in fractions of the frame, bilinear between cell centres, held at the edges. */
export function alphaWeigher(map: AlphaMap): (x: number, y: number) => number {
  const at = (column: number, row: number): number =>
    map.values[Math.min(map.rows - 1, Math.max(0, row)) * map.columns + Math.min(map.columns - 1, Math.max(0, column))] ?? 0;
  return (x, y) => {
    const gridX = Math.min(map.columns - 1, Math.max(0, x * map.columns - 0.5));
    const gridY = Math.min(map.rows - 1, Math.max(0, y * map.rows - 0.5));
    const left = Math.floor(gridX);
    const top = Math.floor(gridY);
    const across = gridX - left;
    const down = gridY - top;
    const upper = at(left, top) * (1 - across) + at(left + 1, top) * across;
    const lower = at(left, top + 1) * (1 - across) + at(left + 1, top + 1) * across;
    return (upper * (1 - down) + lower * down) / CHANNEL_MAX;
  };
}

export const invertAlpha = (map: AlphaMap): AlphaMap => ({ ...map, values: map.values.map((value) => CHANNEL_MAX - value) });

/** The map over the whole frame that `crop` (fractions of it) cuts the map's frame from: nothing outside the crop.
 *  Same grid size, so coarser inside the crop; it is for showing while the crop is edited, never stored. */
export function alphaInWholeFrame(map: AlphaMap, crop: { x: number; y: number; width: number; height: number }): AlphaMap {
  const weightAt = alphaWeigher(map);
  const values = new Uint8Array(map.values.length);
  values.forEach((_unused, index) => {
    const x = ((index % map.columns) + 0.5) / map.columns;
    const y = (Math.floor(index / map.columns) + 0.5) / map.rows;
    const insideX = (x - crop.x) / crop.width;
    const insideY = (y - crop.y) / crop.height;
    const inside = insideX >= 0 && insideX <= 1 && insideY >= 0 && insideY <= 1;
    values[index] = inside ? Math.round(weightAt(insideX, insideY) * CHANNEL_MAX) : 0;
  });
  return { ...map, values };
}
