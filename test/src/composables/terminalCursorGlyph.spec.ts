import { afterEach, describe, expect, it, vi } from "vitest";
import { isRecord } from "../../../common/isRecord";
import { findCursorLayer, glyphScale, holdGlyphInCell, keepCursorGlyphInCell, type CursorLayer } from "../../../src/composables/terminalCursorGlyph";

// A name of its own, so the type check does not follow it into xterm's source.
const XTERM_RULES: string = "../../../node_modules/@xterm/xterm/src/browser/renderer/shared/RendererUtils.ts";

const CELL = 10;
const CIRCLED_ONE = 0x2460;
const fit = (over: Partial<Parameters<typeof glyphScale>[0]> = {}) => ({
  code: CIRCLED_ONE,
  cells: 1,
  inkWidth: 18,
  cellWidth: CELL,
  nextCellEmpty: false,
  ...over,
});

describe("glyphScale", () => {
  it("narrows a glyph to one pixel less than its cell, as the text layer does", () => {
    expect(glyphScale(fit()) * 18).toBeCloseTo(CELL - 1);
  });

  it("leaves a glyph the text layer lets run into an empty cell", () => {
    expect(glyphScale(fit({ nextCellEmpty: true }))).toBe(1);
  });

  it("agrees with xterm's own rule for every character, except the box and block ones it draws itself", async () => {
    const xtermRules: unknown = await import(XTERM_RULES);
    if (!isRecord(xtermRules) || typeof xtermRules.allowRescaling !== "function") throw new Error("xterm no longer has allowRescaling");
    const { allowRescaling } = xtermRules;
    const differing: string[] = [];
    for (let code = 0; code <= 0x1ffff; code++) {
      if (code >= 0x2500 && code <= 0x259f) continue;
      const widths = code % 64 === 0 ? [15, 16] : [16];
      for (const inkWidth of widths) {
        if ((glyphScale(fit({ code, inkWidth })) !== 1) !== allowRescaling(code, 1, inkWidth, CELL)) differing.push(`${code.toString(16)} at ${inkWidth}`);
      }
    }
    expect(differing).toEqual([]);
    expect(glyphScale(fit({ cells: 2 }))).toBe(1);
    expect(glyphScale(fit({ code: 0x2500 }))).toBe(1);
  });
});

interface Drawn {
  clip: number[] | null;
  scale: number;
  at: [number, number];
}

function fakeLayer(ink: { left: number; right: number }) {
  const drawn: Drawn[] = [];
  let state = { clip: null as number[] | null, scale: 1, shift: 0 };
  let rect: number[] = [];
  const saved: (typeof state)[] = [];
  const ctx = {
    font: "",
    save: () => saved.push({ ...state }),
    restore: () => (state = saved.pop() ?? state),
    beginPath: () => (rect = []),
    rect: (...box: number[]) => (rect = box),
    clip: () => (state.clip = rect),
    translate: (dx: number) => (state.shift += dx * state.scale),
    scale: (sx: number) => (state.scale *= sx),
    measureText: () => ({ actualBoundingBoxLeft: ink.left, actualBoundingBoxRight: ink.right }),
  };
  const layer = {
    _ctx: ctx,
    _deviceCellWidth: CELL,
    _deviceCellHeight: 20,
    _deviceCharLeft: 0,
    _getFont: () => "10px x",
    _clipRow() {
      ctx.rect(-1);
      ctx.clip();
    },
    _renderBlockCursor: () => {},
    _fillCharTrueColor(_cell: unknown, x: number) {
      this._clipRow();
      const origin = x * CELL;
      const edge = (offset: number) => (origin + offset) * state.scale + state.shift;
      drawn.push({ clip: state.clip, scale: state.scale, at: [edge(-ink.left), edge(ink.right)] });
    },
  };
  return { layer, drawn, depth: () => saved.length };
}

const cell = (chars: string, width = 1) => ({ getChars: () => chars, getCode: () => chars.codePointAt(0) ?? 0, getWidth: () => width });
const addonWith = (...layers: unknown[]) => ({ _renderer: { _renderLayers: layers } });
const layerOf = (layer: unknown): CursorLayer => {
  const found = findCursorLayer(addonWith({}, layer));
  if (!found) throw new Error("not taken for the cursor layer");
  return found;
};

describe("holdGlyphInCell", () => {
  it("draws a wide glyph narrowed, inside its own cell", () => {
    const { layer, drawn, depth } = fakeLayer({ left: -1, right: 19 });
    const cursor = layerOf(layer);
    holdGlyphInCell(cursor, () => false);
    cursor._fillCharTrueColor(cell("①"), 3, 2);
    expect(drawn[0].clip).toEqual([30, 40, CELL, 20]);
    expect(drawn[0].at[0]).toBeCloseTo(31);
    expect(drawn[0].at[1]).toBeCloseTo(40);
    expect(depth()).toBe(0);
  });

  it("clips, and does not narrow, a glyph the text layer draws at full width", () => {
    const { layer, drawn } = fakeLayer({ left: 0, right: 18 });
    const cursor = layerOf(layer);
    const asked: number[][] = [];
    holdGlyphInCell(cursor, (x, y) => asked.push([x, y]) > 0);
    cursor._fillCharTrueColor(cell("①"), 3, 2);
    expect(drawn[0]).toEqual({ clip: [30, 40, CELL, 20], scale: 1, at: [30, 48] });
    expect(asked).toEqual([[4, 2]]);
  });

  it("gives a full-width character both of its cells", () => {
    const { layer, drawn } = fakeLayer({ left: 0, right: 19 });
    const cursor = layerOf(layer);
    holdGlyphInCell(cursor, () => false);
    cursor._fillCharTrueColor(cell("と", 2), 0, 0);
    expect(drawn[0]).toMatchObject({ clip: [0, 0, 2 * CELL, 20], scale: 1 });
  });
});

describe("keepCursorGlyphInCell", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says so, and does not throw, when the addon is not the one we know", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const term = {
      buffer: {
        get active(): never {
          throw new Error("not reached");
        },
      },
    };
    [null, {}, addonWith(), addonWith({ _ctx: {} })].forEach((addon) => expect(() => keepCursorGlyphInCell(addon, Object.create(term))).not.toThrow());
    expect(warn).toHaveBeenCalledTimes(4);
  });

  it("finds the names it relies on in the addon this app ships", async () => {
    const addon = (await import("@xterm/addon-canvas?raw")).default;
    const names = [
      "_renderer",
      "_renderLayers",
      "_ctx",
      "_renderBlockCursor",
      "_fillCharTrueColor",
      "_clipRow",
      "_getFont",
      "_deviceCellWidth",
      "_deviceCellHeight",
      "_deviceCharLeft",
    ];
    expect(names.filter((name) => !new RegExp(`\\b${name}\\b`).test(addon))).toEqual([]);
  });
});
