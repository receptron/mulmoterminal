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

/** The parts of the addon's cursor layer used here. Private to it, so checked before use. */
export interface CursorLayer {
  _ctx: CanvasRenderingContext2D;
  _deviceCellWidth: number;
  _deviceCellHeight: number;
  _deviceCharLeft: number;
  _getFont(isBold: boolean, isItalic: boolean): string;
  _clipRow(y: number): void;
  _fillCharTrueColor: DrawGlyph;
}

const CURSOR_METHODS = ["_renderBlockCursor", "_fillCharTrueColor", "_clipRow", "_getFont"];
const CURSOR_SIZES = ["_deviceCellWidth", "_deviceCellHeight", "_deviceCharLeft"];

const isCursorLayer = (layer: unknown): layer is CursorLayer =>
  isRecord(layer) &&
  isRecord(layer._ctx) &&
  CURSOR_METHODS.every((name) => typeof layer[name] === "function") &&
  CURSOR_SIZES.every((name) => typeof layer[name] === "number");

export function findCursorLayer(addon: unknown): CursorLayer | null {
  if (!isRecord(addon) || !isRecord(addon._renderer)) return null;
  const layers = addon._renderer._renderLayers;
  return Array.isArray(layers) ? (layers.find(isCursorLayer) ?? null) : null;
}

const LAST_LATIN1_CODE = 0xff;
const WIDE_INK_CELLS = 1.5;

// What the text layer never narrows: `allowRescaling` in xterm's RendererUtils.ts, and the box and
// block characters, which it draws to the cell's size instead of from the font.
const NEVER_NARROWED: readonly (readonly [number, number])[] = [
  [0x2500, 0x259f],
  [0x2600, 0x27bf],
  [0xe000, 0xf8ff],
  [0xfe00, 0xfe0f],
  [0x1f1e6, 0x1f1ff],
  [0x1f300, 0x1f64f],
  [0x1f680, 0x1f6ff],
  [0x1f900, 0x1f9ff],
];

export interface GlyphFit {
  code: number;
  cells: number;
  inkWidth: number;
  cellWidth: number;
  /** Nothing was written in the next cell: the text layer lets the glyph run into it. */
  nextCellEmpty: boolean;
}

/** How much the text layer narrows a glyph, 1 for not at all. */
export function glyphScale({ code, cells, inkWidth, cellWidth, nextCellEmpty }: GlyphFit): number {
  if (cells !== 1 || nextCellEmpty || code <= LAST_LATIN1_CODE) return 1;
  if (inkWidth <= Math.ceil(cellWidth * WIDE_INK_CELLS)) return 1;
  if (NEVER_NARROWED.some(([first, last]) => code >= first && code <= last)) return 1;
  return (cellWidth - 1) / inkWidth;
}

type IsCellEmpty = (x: number, y: number) => boolean;

function clipToCell(layer: CursorLayer, cells: number, x: number, y: number): void {
  const { _ctx: ctx, _deviceCellWidth: width, _deviceCellHeight: height } = layer;
  ctx.beginPath();
  ctx.rect(x * width, y * height, cells * width, height);
  ctx.clip();
}

function narrowLikeText(layer: CursorLayer, cell: CursorCell, x: number, nextCellEmpty: boolean): void {
  const { _ctx: ctx, _deviceCellWidth: cellWidth } = layer;
  ctx.font = layer._getFont(false, false);
  const ink = ctx.measureText(cell.getChars());
  const inkWidth = Math.ceil(ink.actualBoundingBoxLeft) + Math.ceil(ink.actualBoundingBoxRight);
  const scale = glyphScale({ code: cell.getCode(), cells: cell.getWidth(), inkWidth, cellWidth, nextCellEmpty });
  if (scale === 1) return;
  const inkLeft = x * cellWidth + layer._deviceCharLeft - ink.actualBoundingBoxLeft;
  ctx.translate(inkLeft, 0);
  ctx.scale(scale, 1);
  ctx.translate(-inkLeft, 0);
}

export function holdGlyphInCell(layer: CursorLayer, isCellEmpty: IsCellEmpty): void {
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
