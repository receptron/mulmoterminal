import { afterEach, describe, expect, it, vi } from "vitest";
import type { Terminal } from "@xterm/xterm";
import { isRecord } from "../../../common/isRecord";
import { isNarrowed } from "../../../src/composables/terminalCursorGlyph";
import { loadCanvasRenderer } from "../../../src/composables/terminalRenderer";

const shipped = vi.hoisted(() => ({ renderer: undefined as unknown }));
vi.mock("@xterm/addon-canvas", () => ({
  CanvasAddon: class {
    _renderer = shipped.renderer;
    dispose() {}
  },
}));

// A name of its own, so the type check does not follow it into xterm's source.
const XTERM_RULES: string = "../../../node_modules/@xterm/xterm/src/browser/renderer/shared/RendererUtils.ts";
const ADDON_MAP: string = "../../../node_modules/@xterm/addon-canvas/lib/addon-canvas.js.map?raw";

const CELL = 10;
const CELL_HEIGHT = 20;
const CHAR_WIDTH = 9;
const WIDE = 18;
const COLS = 5;

describe("isNarrowed", () => {
  it("is xterm's own rule, for every character", async () => {
    const xtermRules: unknown = await import(XTERM_RULES);
    if (!isRecord(xtermRules) || typeof xtermRules.allowRescaling !== "function") throw new Error("xterm no longer has allowRescaling");
    const { allowRescaling } = xtermRules;
    const differing: string[] = [];
    const compare = (code: number, cells: number, drawnWidth: number, cellWidth: number) => {
      if (isNarrowed({ code, cells, drawnWidth, cellWidth }) !== allowRescaling(code, cells, drawnWidth, cellWidth)) {
        differing.push([code.toString(16), cells, drawnWidth, cellWidth].join(" "));
      }
    };
    for (let code = 0; code <= 0x1ffff; code++) compare(code, 1, WIDE, CELL);
    for (let cellWidth = 5; cellWidth < 40; cellWidth++) {
      for (let drawnWidth = 0; drawnWidth < 80; drawnWidth++) [0, 1, 2].forEach((cells) => compare(0x2460, cells, drawnWidth, cellWidth));
    }
    expect(differing).toEqual([]);
  });

  it("is compared with the same source the addon was built from", async () => {
    const map: unknown = JSON.parse((await import(ADDON_MAP)).default);
    if (!isRecord(map) || !Array.isArray(map.sources) || !Array.isArray(map.sourcesContent)) throw new Error("the addon ships no sources");
    const at = map.sources.findIndex((source) => String(source).endsWith("/renderer/shared/RendererUtils.ts"));
    const xtermSource: unknown = (await import(`${XTERM_RULES}?raw`)).default;
    expect(map.sourcesContent[at]).toBe(xtermSource);
  });
});

type Box = number[];
interface Drawn {
  row: number;
  clip: Box[];
  from: number;
  to: number;
}
/** The colours of the cell once its selection is counted, unlike its own. */
const SELECTED = { bg: 11, fg: 12, ext: 13 };
interface Glyph {
  chars: string;
  cells?: number;
  /** Where the font puts ink, from the character's origin. */
  ink: [number, number];
  advance?: number;
  drawnWidth?: number;
  /** Space the addon leaves before every character. */
  charLeft?: number;
}

const FONT = "10px x";

function fakeAddon(glyph: Glyph) {
  const drawn: Drawn[] = [];
  const rasterized: unknown[][] = [];
  const resolvedFor: number[][] = [];
  const [inkFrom, inkTo] = glyph.ink;
  const rasterize = (...asked: unknown[]) => {
    rasterized.push(asked);
    return { size: { x: glyph.drawnWidth ?? inkTo - inkFrom } };
  };
  let state: { clip: Box[]; scale: number; shift: number } = { clip: [], scale: 1, shift: 0 };
  // As on a real canvas, the path is not part of what save and restore keep.
  let path: Box[] = [];
  const saved: (typeof state)[] = [];
  const layer = {
    _ctx: {
      font: "another layer's",
      save: () => saved.push({ ...state }),
      restore: () => (state = saved.pop() ?? state),
      beginPath: () => (path = []),
      rect: (x: number, y: number, width: number, height: number) => path.push([x * state.scale + state.shift, y, width * state.scale, height]),
      clip: () => (state.clip = [...path]),
      translate(dx: number, dy: number) {
        if (dy !== 0) throw new Error("moved off its row");
        state.shift += dx * state.scale;
      },
      scale(sx: number, sy: number) {
        if (sy !== 1) throw new Error("changed in height");
        state.scale *= sx;
      },
      measureText() {
        if (this.font !== FONT) throw new Error(`measured in ${this.font}`);
        return { width: glyph.advance ?? WIDE, actualBoundingBoxLeft: -inkFrom, actualBoundingBoxRight: inkTo };
      },
    },
    _charAtlas: { getRasterizedGlyph: rasterize, getRasterizedGlyphCombinedChar: rasterize },
    _deviceCellWidth: CELL,
    _deviceCellHeight: CELL_HEIGHT,
    _deviceCharLeft: glyph.charLeft ?? 0,
    _deviceCharWidth: CHAR_WIDTH,
    // The addon draws this character in the regular face, whatever the cell's style.
    _getFont: (isBold: boolean, isItalic: boolean) => (isBold || isItalic ? "another face" : FONT),
    // The result is one object, written over by each resolve, as in the addon.
    _cellColorResolver: {
      result: { bg: 0, fg: 0, ext: 0 },
      resolve(_cell: unknown, ...where: number[]) {
        resolvedFor.push(where);
        Object.assign(this.result, SELECTED);
      },
    },
    _clipRow(y: number) {
      this._ctx.rect(0, y * CELL_HEIGHT, COLS * CELL, CELL_HEIGHT);
      this._ctx.clip();
    },
    _renderBlockCursor(x: number, y: number) {
      const { chars, cells = 1 } = glyph;
      // xterm gives a combined character the code of its last UTF-16 unit.
      const code = [...chars].length === 1 ? (chars.codePointAt(0) ?? 0) : chars.charCodeAt(chars.length - 1) || 0;
      const cell = { fg: 1, bg: 2, extended: { ext: 3 }, getChars: () => chars, getCode: () => code, getWidth: () => cells };
      this._fillCharTrueColor(cell, x, y);
    },
    _fillCharTrueColor(_cell: unknown, x: number, y: number) {
      this._clipRow(y);
      const place = (offset: number) => (x * CELL + this._deviceCharLeft + offset) * state.scale + state.shift;
      drawn.push({ row: y, clip: state.clip, from: place(inkFrom), to: place(inkTo) });
    },
  };
  return { layer, drawn, rasterized, resolvedFor, unrestored: () => saved.length };
}

const SCROLLED_BY = 100;
/** A terminal scrolled into its history, with these codes in the row the cursor is on. */
const termWith = (codes: number[], row = 0) => {
  const line = { getCell: (x: number) => (x < COLS ? { getCode: () => codes[x] ?? 0 } : undefined) };
  const active = { viewportY: SCROLLED_BY, getLine: (y: number) => (y === SCROLLED_BY + row ? line : undefined) };
  const term: unknown = { loadAddon: () => {}, clearTextureAtlas: () => {}, buffer: { active } };
  const isTerminal = (value: unknown): value is Terminal => isRecord(value) && "buffer" in value;
  if (!isTerminal(term)) throw new Error("not a terminal");
  return term;
};

const X = 0x78;
const SPACE = 0x20;
const WRITTEN = [X, X, X, X, X];

function drawCursor(glyph: Glyph, at: [number, number], codes = WRITTEN) {
  const addon = fakeAddon(glyph);
  shipped.renderer = { _renderLayers: [{}, addon.layer] };
  loadCanvasRenderer(termWith(codes, at[1]));
  addon.layer._renderBlockCursor(...at);
  return addon;
}

describe("the character under a block cursor", () => {
  const circled: Glyph = { chars: "①", ink: [1, 1 + WIDE] };
  const inCell = (x: number, y: number, cells = 1) => [[x * CELL, y * CELL_HEIGHT, cells * CELL, CELL_HEIGHT]];

  it("is narrowed to fit its cell when it is wider", () => {
    const { drawn, unrestored } = drawCursor(circled, [3, 2]);
    expect(drawn[0].row).toBe(2);
    expect(drawn[0].clip).toEqual(inCell(3, 2));
    expect(drawn[0].from).toBeCloseTo(31);
    expect(drawn[0].to).toBeCloseTo(40);
    expect(unrestored()).toBe(0);
  });

  it("is not stretched when the text is wide only by its underline, which the cursor does not draw", () => {
    const { drawn } = drawCursor({ chars: "\u23bf", ink: [2, 6], drawnWidth: WIDE }, [0, 0]);
    expect(drawn[0]).toMatchObject({ from: 2, to: 6 });
  });

  it("starts where the text starts it", () => {
    const { drawn } = drawCursor({ ...circled, charLeft: 2 }, [3, 2]);
    expect(drawn[0].from).toBeCloseTo(33);
    expect(drawn[0].to).toBeCloseTo(42);
  });

  it("is held in its own cell again after the cursor has moved", () => {
    const { layer, drawn } = drawCursor(circled, [3, 2]);
    layer._renderBlockCursor(1, 0);
    expect(drawn[1].clip).toEqual(inCell(1, 0));
  });

  it.each([
    ["nothing was written after it", { x: 1, codes: [X, X] }, false],
    ["a space was written after it", { x: 1, codes: [X, X, SPACE] }, true],
    ["it is in the last column", { x: COLS - 1, codes: WRITTEN }, true],
  ])("when %s, is as wide as in the text", (_when, { x, codes }, narrowed) => {
    const { drawn } = drawCursor(circled, [x, 2], codes);
    expect(drawn[0].clip).toEqual(inCell(x, 2));
    expect(drawn[0].to - drawn[0].from < WIDE).toBe(narrowed);
  });

  it("is narrowed before an empty cell too when only its ink is wide", () => {
    const { drawn, rasterized } = drawCursor({ chars: "a\u0361", ink: [0, WIDE], advance: CHAR_WIDTH + 0.5 }, [0, 0], [X]);
    expect(drawn[0].to).toBeCloseTo(CELL - 1);
    expect(rasterized).toEqual([["a\u0361", 11, 12, 13, true]]);
  });

  it("is not narrowed before an empty cell when it is wider than the font's characters, if not than the cell", () => {
    const { drawn } = drawCursor({ ...circled, advance: CELL + 0.5 }, [0, 0], [X]);
    expect(drawn[0].to).toBe(1 + WIDE);
  });

  it("is not narrowed when it is an emoji", () => {
    const { drawn } = drawCursor({ chars: "\u{1f600}", ink: [1, 1 + WIDE] }, [0, 0]);
    expect(drawn[0].to).toBe(1 + WIDE);
  });

  it("is a space, as in the text, where nothing was written", () => {
    expect(drawCursor({ chars: "", ink: [0, 0] }, [0, 0], []).rasterized[0][0]).toBe(SPACE);
  });

  it("goes by the width the text layer draws, in the colours it draws it in", () => {
    const wideInText = drawCursor({ ...circled, ink: [0, 15], drawnWidth: 16 }, [2, 1]);
    expect(wideInText.drawn[0].to).toBeCloseTo(3 * CELL - 1);
    expect(wideInText.rasterized).toEqual([[0x2460, 11, 12, 13, true]]);
    expect(wideInText.resolvedFor).toEqual([[2, SCROLLED_BY + 1, CELL]]);
    const fitsInText = drawCursor({ ...circled, ink: [0, 16], drawnWidth: 15 }, [0, 0]);
    expect(fitsInText.drawn[0].to).toBe(16);
  });

  it("keeps both cells when it is a full-width one", () => {
    const { drawn } = drawCursor({ chars: "と", cells: 2, ink: [0, 19] }, [0, 0]);
    expect(drawn[0]).toMatchObject({ clip: inCell(0, 0, 2), from: 0, to: 19 });
  });

  it("is still held in its cell while there is no atlas", () => {
    const addon = fakeAddon(circled);
    shipped.renderer = { _renderLayers: [Object.assign(addon.layer, { _charAtlas: undefined })] };
    loadCanvasRenderer(termWith(WRITTEN));
    addon.layer._renderBlockCursor(0, 0);
    expect(addon.drawn[0]).toMatchObject({ clip: inCell(0, 0), from: 1, to: 1 + WIDE });
  });
});

describe("an addon that is not the one we know", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([[undefined], [{}], [{ _renderLayers: [] }], [{ _renderLayers: [{ _ctx: {} }] }]])("still renders, and says so: %j", (renderer) => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    shipped.renderer = renderer;
    expect(loadCanvasRenderer(termWith(WRITTEN))).not.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("is not the one this app ships", async () => {
    const addon = (await import("@xterm/addon-canvas?raw")).default;
    const { layer } = fakeAddon({ chars: "x", ink: [0, 1] });
    const names = ["_renderer", "_renderLayers", "getRasterizedGlyph", "getRasterizedGlyphCombinedChar", ...Object.keys(layer)];
    expect(names.filter((name) => !new RegExp(`\\b${name}\\b`).test(addon))).toEqual([]);
    const resolver = ["resolve(", "result.bg", "result.fg", "result.ext"];
    expect(resolver.filter((member) => !addon.includes(`_cellColorResolver.${member}`))).toEqual([]);
  });
});
