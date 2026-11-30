import { describe, it, expect, vi } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import {
  alphaInWholeFrame,
  alphaWeigher,
  BRUSH_LONG_SIDE,
  brushGrid,
  decodeAlpha,
  emptyAlpha,
  encodeAlpha,
  invertAlpha,
  paintStroke,
  type AlphaMap,
  type BrushTool,
} from "../../../plugins/retouchPhoto/brush";

const CLOSE = 6;
const SAMPLES = 200;
const hard: BrushTool = { size: 10, softness: 0, erase: false };
const soft: BrushTool = { size: 10, softness: 100, erase: false };

/** A map of mostly empty cells with a few runs of random values, the kind a stroke leaves. */
function generatedMap(seed: number): AlphaMap {
  const random = seededRandom(seed);
  const columns = 1 + random.below(BRUSH_LONG_SIDE);
  const rows = 1 + random.below(BRUSH_LONG_SIDE);
  const values = new Uint8Array(columns * rows);
  Array.from({ length: random.below(6) }).forEach(() => {
    const start = random.below(values.length);
    values.fill(random.below(256), start, Math.min(values.length, start + 1 + random.below(40)));
  });
  return { columns, rows, values };
}

const at = (map: AlphaMap, column: number, row: number): number => map.values[row * map.columns + column] ?? Number.NaN;

describe("brushGrid", () => {
  it("puts the long side's cells on whichever side is longer, keeping the cells square", () => {
    expect(brushGrid(2)).toEqual({ columns: BRUSH_LONG_SIDE, rows: BRUSH_LONG_SIDE / 2 });
    expect(brushGrid(0.5)).toEqual({ columns: BRUSH_LONG_SIDE / 2, rows: BRUSH_LONG_SIDE });
    expect(brushGrid(1)).toEqual({ columns: BRUSH_LONG_SIDE, rows: BRUSH_LONG_SIDE });
  });

  it("keeps at least one cell on a very long frame, and treats an unusable aspect as square", () => {
    expect(brushGrid(1000)).toEqual({ columns: BRUSH_LONG_SIDE, rows: 1 });
    expect(brushGrid(0.001)).toEqual({ columns: 1, rows: BRUSH_LONG_SIDE });
    [0, -1, Number.NaN, Number.POSITIVE_INFINITY].forEach((aspect) => expect(brushGrid(aspect)).toEqual(brushGrid(1)));
  });
});

describe("encodeAlpha and decodeAlpha", () => {
  it("round-trips any map, and writes each map one way only", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => generatedMap(seed)).forEach((map) => {
      const text = encodeAlpha(map.values);
      expect(decodeAlpha(text, map.values.length)).toEqual(map.values);
      expect(text.split(",").every((run, index, runs) => index === 0 || run.split("x")[0] !== runs[index - 1]?.split("x")[0])).toBe(true);
    });
  });

  it("reads the longest text a map can have, and refuses a longer one before taking it apart", () => {
    const busiest = Uint8Array.from({ length: 16 }, (_unused, index) => (index % 2 === 0 ? 255 : 254));
    expect(decodeAlpha(encodeAlpha(busiest), busiest.length)).toEqual(busiest);
    const split = vi.spyOn(String.prototype, "split");
    expect(decodeAlpha(`${"0x1,".repeat(100_000)}0x1`, 16)).toBeNull();
    expect(split).not.toHaveBeenCalled();
    split.mockRestore();
  });

  it("writes an empty map as one run", () => {
    expect(encodeAlpha(emptyAlpha(4, 3).values)).toBe("0x12");
  });

  it.each([
    [undefined, 4],
    [7, 4],
    ["", 4],
    ["0x3", 4],
    ["0x5", 4],
    ["256x4", 4],
    ["0x0,0x4", 4],
    ["0x2,", 4],
    [" 0x4", 4],
    ["-1x4", 4],
    ["0x2;0x2", 4],
    ["1.5x4", 4],
    ["0x4", 0],
  ])("refuses %j for %i cells", (text, cells) => {
    expect(decodeAlpha(text, cells)).toBeNull();
  });
});

describe("paintStroke", () => {
  const blank = () => emptyAlpha(20, 20);

  it("paints full at the dab's centre and nothing well outside it, leaving the map it was given alone", () => {
    const map = blank();
    const painted = paintStroke(map, [0.5, 0.5], [0.5, 0.5], hard);
    expect(at(painted, 10, 10)).toBe(255);
    expect(at(painted, 0, 0)).toBe(0);
    expect(map.values.every((value) => value === 0)).toBe(true);
  });

  it("fades over its softness and has a hard edge without", () => {
    const painted = paintStroke(blank(), [0.5, 0.5], [0.5, 0.5], soft);
    const values = [10, 11, 12].map((column) => at(painted, column, 10));
    expect(values[0]).toBeGreaterThan(values[1] ?? 0);
    expect(values[1]).toBeGreaterThan(0);
    const edge = paintStroke(blank(), [0.5, 0.5], [0.5, 0.5], hard);
    expect(new Set(edge.values)).toEqual(new Set([0, 255]));
  });

  it("paints something with the smallest brush wherever it lands, even on the corner between four cells", () => {
    const smallest = paintStroke(emptyAlpha(64, 64), [0.5, 0.5], [0.5, 0.5], { size: 1, softness: 0, erase: false });
    expect(Math.max(...smallest.values)).toBe(255);
    const softest = paintStroke(emptyAlpha(64, 64), [0.5, 0.5], [0.5, 0.5], { size: 1, softness: 100, erase: false });
    expect(Math.max(...softest.values)).toBeGreaterThan(0);
  });

  it("paints a round dab on screen when the photo was turned after the brush was made", () => {
    // A grid made for a 2:1 photo, now shown on a 1:2 frame: cells twice as tall as they are wide... in reverse.
    const turned = paintStroke(emptyAlpha(64, 32), [0.5, 0.5], [0.5, 0.5], { size: 20, softness: 0, erase: false }, 0.5);
    const across = Array.from({ length: 64 }, (_unused, column) => at(turned, column, 16)).filter((value) => value === 255).length;
    const down = Array.from({ length: 32 }, (_unused, row) => at(turned, 32, row)).filter((value) => value === 255).length;
    const widthOnScreen = (across / 64) * 0.5;
    const heightOnScreen = down / 32;
    expect(widthOnScreen / heightOnScreen).toBeGreaterThan(0.85);
    expect(widthOnScreen / heightOnScreen).toBeLessThan(1.15);
  });

  it("paints a line along a fast stroke, not only its ends", () => {
    const painted = paintStroke(blank(), [0.05, 0.5], [0.95, 0.5], { ...hard, size: 3 });
    Array.from({ length: 18 }, (_unused, index) => index + 1).forEach((column) => expect(at(painted, column, 10)).toBe(255));
  });

  it("keeps a stroke's strongest value when painted over, so a second pass does not harden its edge", () => {
    const once = paintStroke(blank(), [0.5, 0.5], [0.5, 0.5], soft);
    const twice = paintStroke(once, [0.5, 0.5], [0.5, 0.5], soft);
    expect(twice.values).toEqual(once.values);
    // A second dab whose soft edge reaches the first one's centre leaves that centre as strong as it was.
    const beside = paintStroke(once, [0.6, 0.5], [0.6, 0.5], soft);
    expect(at(beside, 10, 10)).toBe(at(once, 10, 10));
  });

  it("erases with the same brush, softly at its edge, and leaves an empty cell empty", () => {
    const full = { columns: 20, rows: 20, values: new Uint8Array(400).fill(255) };
    // Half soft: a hard core the size of half the radius, then a fade.
    const erased = paintStroke(full, [0.5, 0.5], [0.5, 0.5], { size: 10, softness: 50, erase: true });
    expect(at(erased, 10, 10)).toBe(0);
    expect(at(erased, 11, 10)).toBeGreaterThan(0);
    expect(at(erased, 11, 10)).toBeLessThan(255);
    expect(at(erased, 0, 0)).toBe(255);
    expect(paintStroke(blank(), [0.5, 0.5], [0.5, 0.5], { ...soft, erase: true }).values.every((value) => value === 0)).toBe(true);
  });
});

describe("alphaWeigher", () => {
  const map: AlphaMap = { columns: 2, rows: 1, values: Uint8Array.from([0, 255]) };

  it("is the cell's value at its centre, a blend between centres, and held past the outer ones", () => {
    const weightAt = alphaWeigher(map);
    expect(weightAt(0.25, 0.5)).toBe(0);
    expect(weightAt(0.75, 0.5)).toBe(1);
    expect(weightAt(0.5, 0.5)).toBeCloseTo(0.5, CLOSE);
    expect(weightAt(0, 0)).toBe(0);
    expect(weightAt(1, 1)).toBe(1);
  });
});

describe("invertAlpha and alphaInWholeFrame", () => {
  it("inverts each cell and back", () => {
    const map = generatedMap(5);
    expect(invertAlpha(map).values.every((value, index) => value === 255 - (map.values[index] ?? 0))).toBe(true);
    expect(invertAlpha(invertAlpha(map)).values).toEqual(map.values);
  });

  it("is empty outside the crop and follows the painting inside it", () => {
    const painted = paintStroke(emptyAlpha(32, 32), [0.5, 0.5], [0.5, 0.5], { ...hard, size: 20 });
    const crop = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
    const whole = alphaWeigher(alphaInWholeFrame(painted, crop));
    const inside = alphaWeigher(painted);
    expect(whole(0.05, 0.05)).toBe(0);
    expect(whole(0.95, 0.5)).toBe(0);
    expect(whole(0.5, 0.5)).toBeCloseTo(inside(0.5, 0.5), 1);
    expect(whole(0.25 + 0.5 * 0.1, 0.5)).toBeCloseTo(inside(0.1, 0.5), 1);
  });
});
