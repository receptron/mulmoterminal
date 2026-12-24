import type { Terminal } from "@xterm/xterm";
import { isRecord } from "../../common/isRecord";

// The canvas addon draws the character under a block cursor on a layer of its own, straight from the
// font: `rescaleOverlappingGlyphs` is not applied there, and only the cursor's cell is cleared when
// the cursor leaves. A glyph wider than its cell cuts into the next character, and the cut stays.
// So that draw is held inside the cell, and narrowed when the text layer narrows the same glyph.

interface CursorCell {
  fg: number;
  bg: number;
  extended: { ext: number };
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

/** The parts of the addon's cursor layer used here. Private to it, so checked before use. */
interface CursorLayer {
  _ctx: CanvasRenderingContext2D;
  _deviceCellWidth: number;
  _deviceCellHeight: number;
  _deviceCharLeft: number;
  _deviceCharWidth: number;
  /** Not there until the terminal has been measured. */
  _charAtlas?: unknown;
  _getFont(isBold: boolean, isItalic: boolean): string;
  _clipRow(y: number): void;
  _fillCharTrueColor: DrawGlyph;
}

const CURSOR_METHODS = ["_renderBlockCursor", "_fillCharTrueColor", "_clipRow", "_getFont"];
const CURSOR_SIZES = ["_deviceCellWidth", "_deviceCellHeight", "_deviceCharLeft", "_deviceCharWidth"];

const isCursorLayer = (layer: unknown): layer is CursorLayer =>
  isRecord(layer) &&
  isRecord(layer._ctx) &&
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

type IsCellEmpty = (x: number, y: number) => boolean;

function clipToCell(layer: CursorLayer, cells: number, x: number, y: number): void {
  const { _ctx: ctx, _deviceCellWidth: width, _deviceCellHeight: height } = layer;
  ctx.beginPath();
  ctx.rect(x * width, y * height, cells * width, height);
  ctx.clip();
}

function widthInText(layer: CursorLayer, cell: CursorCell): number {
  const atlas = layer._charAtlas;
  if (!isGlyphAtlas(atlas)) return 0;
  const { bg, fg, extended } = cell;
  const chars = cell.getChars();
  const glyph =
    chars.length > 1
      ? atlas.getRasterizedGlyphCombinedChar(chars, bg, fg, extended.ext, true)
      : atlas.getRasterizedGlyph(cell.getCode() || SPACE_CODE, bg, fg, extended.ext, true);
  return glyph.size.x;
}

function narrowLikeText(layer: CursorLayer, cell: CursorCell, x: number, nextCellEmpty: boolean): void {
  const { _ctx: ctx, _deviceCellWidth: cellWidth } = layer;
  if (!isNarrowed({ code: cell.getCode(), cells: cell.getWidth(), drawnWidth: widthInText(layer, cell), cellWidth })) return;
  ctx.font = layer._getFont(false, false);
  const ink = ctx.measureText(cell.getChars());
  // TextRenderLayer's `_isOverlapping`: such a glyph is drawn over the empty cell after it.
  if (nextCellEmpty && Math.floor(ink.width) > layer._deviceCharWidth) return;
  const inkWidth = ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight;
  const scale = Math.min(1, (cellWidth - 1) / inkWidth);
  const inkLeft = x * cellWidth + layer._deviceCharLeft - ink.actualBoundingBoxLeft;
  ctx.translate(inkLeft, 0);
  ctx.scale(scale, 1);
  ctx.translate(-inkLeft, 0);
}

function holdGlyphInCell(layer: CursorLayer, isCellEmpty: IsCellEmpty): void {
  const drawGlyph = layer._fillCharTrueColor.bind(layer);
  // The draw clips to the row itself; narrowed, that would cut a glyph in the last column.
  layer._clipRow = () => {};
  layer._fillCharTrueColor = (cell, x, y) => {
    layer._ctx.save();
    clipToCell(layer, cell.getWidth(), x, y);
    narrowLikeText(layer, cell, x, isCellEmpty(x + 1, y));
    drawGlyph(cell, x, y);
    layer._ctx.restore();
  };
}

/** Never throws: without it the cursor is drawn as the addon draws it. */
export function keepCursorGlyphInCell(addon: unknown, term: Pick<Terminal, "buffer">): void {
  const layer = findCursorLayer(addon);
  if (!layer) {
    console.warn("[terminal] the canvas renderer has no cursor layer we know — a wide character under the cursor can cover the next one");
    return;
  }
  holdGlyphInCell(layer, (x, y) => {
    const buffer = term.buffer.active;
    return (
      buffer
        .getLine(buffer.viewportY + y)
        ?.getCell(x)
        ?.getCode() === 0
    );
  });
}
