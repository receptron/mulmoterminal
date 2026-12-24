import type { Terminal } from "@xterm/xterm";
import { isRecord } from "../../common/isRecord";

// The canvas addon draws the character under a block cursor on a layer of its own, straight from the
// font: `rescaleOverlappingGlyphs` is not applied there, and only the cursor's cell is cleared when
// the cursor leaves. A glyph wider than its cell cuts into the next character, and the cut stays.
// So that draw is held inside the cell, and narrowed when the text layer narrows the same glyph.

interface CursorCell {
  getChars(): string;
  getCode(): number;
  getWidth(): number;
}

type DrawGlyph = (cell: CursorCell, x: number, y: number) => void;

type Rasterize<Glyph> = (glyph: Glyph, bg: number, fg: number, ext: number, restrictToCellHeight: boolean) => { size: { x: number } };

/** The glyphs as the text layer draws them. */
interface GlyphAtlas {
  getRasterizedGlyph: Rasterize<number>;
  getRasterizedGlyphCombinedChar: Rasterize<string>;
}

/** What a cell is drawn in once selection and decorations are counted. The text layer resolves its atlas key the same way. */
interface CellColors {
  resolve(cell: CursorCell, x: number, bufferRow: number, deviceCellWidth: number): void;
  result: { bg: number; fg: number; ext: number };
}

/** The parts of the addon's cursor layer used here. Private to it, so checked before use. */
interface CursorLayer {
  _ctx: CanvasRenderingContext2D;
  _deviceCellWidth: number;
  _deviceCellHeight: number;
  _deviceCharLeft: number;
  _deviceCharWidth: number;
  /** Not there until the terminal has been measured. */
  _charAtlas?: unknown;
  _cellColorResolver: CellColors;
  _getFont(isBold: boolean, isItalic: boolean): string;
  _clipRow(y: number): void;
  _fillCharTrueColor: DrawGlyph;
}

const CURSOR_METHODS = ["_renderBlockCursor", "_fillCharTrueColor", "_clipRow", "_getFont"];
const CURSOR_SIZES = ["_deviceCellWidth", "_deviceCellHeight", "_deviceCharLeft", "_deviceCharWidth"];

const isCursorLayer = (layer: unknown): layer is CursorLayer =>
  isRecord(layer) &&
  isRecord(layer._ctx) &&
  isRecord(layer._cellColorResolver) &&
  isRecord(layer._cellColorResolver.result) &&
  typeof layer._cellColorResolver.resolve === "function" &&
  CURSOR_METHODS.every((name) => typeof layer[name] === "function") &&
  CURSOR_SIZES.every((name) => typeof layer[name] === "number");

const isGlyphAtlas = (atlas: unknown): atlas is GlyphAtlas =>
  isRecord(atlas) && typeof atlas.getRasterizedGlyph === "function" && typeof atlas.getRasterizedGlyphCombinedChar === "function";

function findCursorLayer(addon: unknown): CursorLayer | null {
  if (!isRecord(addon) || !isRecord(addon._renderer)) return null;
  const layers = addon._renderer._renderLayers;
  return Array.isArray(layers) ? (layers.find(isCursorLayer) ?? null) : null;
}

const SPACE_CODE = 0x20;
const LAST_LATIN1_CODE = 0xff;
const WIDE_INK_CELLS = 1.5;

// Emoji, powerline and Nerd Font glyphs, as xterm's RendererUtils.ts has them.
const NEVER_NARROWED: readonly (readonly [number, number])[] = [
  [0x2600, 0x27bf],
  [0xe000, 0xf8ff],
  [0xfe00, 0xfe0f],
  [0x1f1e6, 0x1f1ff],
  [0x1f300, 0x1f64f],
  [0x1f680, 0x1f6ff],
  [0x1f900, 0x1f9ff],
];

interface DrawnGlyph {
  code: number;
  cells: number;
  drawnWidth: number;
  cellWidth: number;
}

/** xterm's `allowRescaling`, which the addon does not export. */
export function isNarrowed({ code, cells, drawnWidth, cellWidth }: DrawnGlyph): boolean {
  if (cells !== 1 || code <= LAST_LATIN1_CODE) return false;
  if (drawnWidth <= Math.ceil(cellWidth * WIDE_INK_CELLS)) return false;
  return !NEVER_NARROWED.some(([first, last]) => code >= first && code <= last);
}

type Buffers = Pick<Terminal, "buffer">;

function isCellEmpty(term: Buffers, x: number, bufferRow: number): boolean {
  const line = term.buffer.active.getLine(bufferRow);
  return line?.getCell(x)?.getCode() === 0;
}

function clipToCell(layer: CursorLayer, cells: number, x: number, y: number): void {
  const { _ctx: ctx, _deviceCellWidth: width, _deviceCellHeight: height } = layer;
  ctx.beginPath();
  ctx.rect(x * width, y * height, cells * width, height);
  ctx.clip();
}

function widthInText(layer: CursorLayer, cell: CursorCell, x: number, bufferRow: number): number {
  const atlas = layer._charAtlas;
  if (!isGlyphAtlas(atlas)) return 0;
  layer._cellColorResolver.resolve(cell, x, bufferRow, layer._deviceCellWidth);
  const { bg, fg, ext } = layer._cellColorResolver.result;
  const chars = cell.getChars();
  const glyph =
    chars.length > 1
      ? atlas.getRasterizedGlyphCombinedChar(chars, bg, fg, ext, true)
      : atlas.getRasterizedGlyph(cell.getCode() || SPACE_CODE, bg, fg, ext, true);
  return glyph.size.x;
}

function narrowLikeText(layer: CursorLayer, cell: CursorCell, x: number, bufferRow: number, term: Buffers): void {
  const { _ctx: ctx, _deviceCellWidth: cellWidth } = layer;
  if (!isNarrowed({ code: cell.getCode(), cells: cell.getWidth(), drawnWidth: widthInText(layer, cell, x, bufferRow), cellWidth })) return;
  ctx.font = layer._getFont(false, false);
  const ink = ctx.measureText(cell.getChars());
  // TextRenderLayer's `_isOverlapping`: such a glyph is drawn over the empty cell after it.
  if (Math.floor(ink.width) > layer._deviceCharWidth && isCellEmpty(term, x + 1, bufferRow)) return;
  const inkWidth = ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight;
  const scale = Math.min(1, (cellWidth - 1) / inkWidth);
  const inkLeft = x * cellWidth + layer._deviceCharLeft - ink.actualBoundingBoxLeft;
  ctx.translate(inkLeft, 0);
  ctx.scale(scale, 1);
  ctx.translate(-inkLeft, 0);
}

function holdGlyphInCell(layer: CursorLayer, term: Buffers): void {
  const drawGlyph = layer._fillCharTrueColor.bind(layer);
  // The draw clips to the row itself; narrowed, that would cut a glyph in the last column.
  layer._clipRow = () => {};
  layer._fillCharTrueColor = (cell, x, y) => {
    layer._ctx.save();
    clipToCell(layer, cell.getWidth(), x, y);
    narrowLikeText(layer, cell, x, term.buffer.active.viewportY + y, term);
    drawGlyph(cell, x, y);
    layer._ctx.restore();
  };
}

/** Never throws: without it the cursor is drawn as the addon draws it. */
export function keepCursorGlyphInCell(addon: unknown, term: Buffers): void {
  const layer = findCursorLayer(addon);
  if (!layer) {
    console.warn("[terminal] the canvas renderer has no cursor layer we know — a wide character under the cursor can cover the next one");
    return;
  }
  holdGlyphInCell(layer, term);
}
