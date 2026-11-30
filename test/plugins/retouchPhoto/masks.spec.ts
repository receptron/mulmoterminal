import { describe, it, expect } from "vitest";
import {
  applyMasks,
  brushShape,
  hasMasks,
  isMasksShape,
  MASKABLE,
  MAX_MASKS,
  maskCoverage,
  masksInWholeFrame,
  maskWeight,
  normalizeMasks,
  type Mask,
  type MaskShape,
} from "../../../plugins/retouchPhoto/masks";
import { emptyAlpha, paintStroke } from "../../../plugins/retouchPhoto/brush";

const CLOSE = 9;
const WIDTH = 40;
const HEIGHT = 30;
const GREY = 128;

const sky: MaskShape = { kind: "linear", x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 };
const face: MaskShape = { kind: "radial", cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.2, angle: 0, feather: 50, invert: false };

function grey(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(GREY);
  Array.from({ length: WIDTH * HEIGHT }, (_unused, pixel) => (data[pixel * 4 + 3] = 200));
  return data;
}
const at = (data: Uint8ClampedArray, x: number, y: number) => data[(y * WIDTH + x) * 4] ?? Number.NaN;

describe("maskWeight", () => {
  it("runs a linear gradient from full at its start to none at its end, constant beyond", () => {
    expect(maskWeight(sky, 0.5, 0, WIDTH, HEIGHT)).toBe(1);
    expect(maskWeight(sky, 0.5, 0.25, WIDTH, HEIGHT)).toBeCloseTo(0.5, CLOSE);
    expect(maskWeight(sky, 0.5, 0.5, WIDTH, HEIGHT)).toBe(0);
    expect(maskWeight(sky, 0.2, 0.9, WIDTH, HEIGHT)).toBe(0);
    expect(maskWeight(sky, 0.9, -0.2, WIDTH, HEIGHT)).toBe(1);
  });

  it("is full inside an ellipse, fades over its feather, and is none outside; the reverse when inverted", () => {
    expect(maskWeight(face, 0.5, 0.5, WIDTH, HEIGHT)).toBe(1);
    expect(maskWeight(face, 0.5 + 0.2 * 0.75, 0.5, WIDTH, HEIGHT)).toBeGreaterThan(0);
    expect(maskWeight(face, 0.5 + 0.2 * 0.75, 0.5, WIDTH, HEIGHT)).toBeLessThan(1);
    expect(maskWeight(face, 0.95, 0.95, WIDTH, HEIGHT)).toBe(0);
    expect(maskWeight({ ...face, invert: true }, 0.95, 0.95, WIDTH, HEIGHT)).toBe(1);
  });

  it("gives a hard edge with no feather, a number even exactly on the ellipse's edge", () => {
    const hard: MaskShape = { ...face, rx: 0.25, ry: 0.25, feather: 0 };
    expect(maskWeight(hard, 0.75, 0.5, WIDTH, HEIGHT)).toBe(0);
    expect(maskWeight(hard, 0.74, 0.5, WIDTH, HEIGHT)).toBe(1);
    expect(maskWeight({ ...hard, invert: true }, 0.75, 0.5, WIDTH, HEIGHT)).toBe(1);
  });

  it("turns an ellipse clockwise on screen: at 45 degrees its long axis runs down to the right", () => {
    const slanted: MaskShape = { ...face, rx: 0.4, ry: 0.02, feather: 0, angle: 45 };
    const STEP_PX = 8;
    expect(maskWeight(slanted, 0.5 + STEP_PX / WIDTH, 0.5 + STEP_PX / HEIGHT, WIDTH, HEIGHT)).toBe(1);
    expect(maskWeight(slanted, 0.5 - STEP_PX / WIDTH, 0.5 + STEP_PX / HEIGHT, WIDTH, HEIGHT)).toBe(0);
  });

  it("turns an ellipse clockwise by its angle", () => {
    const long: MaskShape = { ...face, rx: 0.4, ry: 0.05, feather: 0 };
    const turned: MaskShape = { ...long, angle: 90 };
    expect(maskWeight(long, 0.8, 0.5, WIDTH, HEIGHT)).toBe(1);
    expect(maskWeight(turned, 0.8, 0.5, WIDTH, HEIGHT)).toBe(0);
    expect(maskWeight(turned, 0.5, 0.8, WIDTH, HEIGHT)).toBe(1);
  });
});

describe("normalizeMasks and isMasksShape", () => {
  it("keeps usable masks, names unnamed ones, drops ones without a known shape, and stops at the maximum", () => {
    const masks = normalizeMasks([
      { name: " sky ", shape: sky, adjustments: { exposure: -0.5, sharpness: 50, contrast: 500 } },
      { shape: { kind: "radial", cx: 2, cy: -1, rx: 0, ry: 0.3, feather: 300 }, adjustments: {} },
      { name: "nothing", shape: { kind: "star" }, adjustments: {} },
      ...Array.from({ length: MAX_MASKS + 2 }, (_unused, index) => ({ name: `extra ${index}`, shape: sky, adjustments: {} })),
    ]);
    expect(masks).toHaveLength(MAX_MASKS);
    expect(masks[0]).toEqual({ name: "sky", shape: sky, adjustments: { exposure: -0.5, contrast: 100 } });
    expect(masks[1]?.name).toBe("mask 2");
    expect(masks[1]?.shape).toEqual({ kind: "radial", cx: 1, cy: 0, rx: 0.01, ry: 0.3, angle: 0, feather: 100, invert: false });
    expect(isMasksShape(masks)).toBe(true);
  });

  it("keeps only the light and colour adjustments", () => {
    expect(MASKABLE).toContain("exposure");
    expect(MASKABLE).toContain("vibrance");
    expect(MASKABLE).not.toContain("sharpness");
    expect(MASKABLE).not.toContain("vignette");
  });

  it.each([
    ["not a list", { name: "sky" }],
    ["a shape out of range", [{ name: "sky", shape: { ...sky, x1: 3 }, adjustments: {} }]],
    ["an adjustment it cannot take", [{ name: "sky", shape: sky, adjustments: { grain: 10 } }]],
    ["too many", Array.from({ length: MAX_MASKS + 1 }, () => ({ name: "m", shape: sky, adjustments: {} }))],
  ])("refuses %s", (_label, value) => {
    expect(isMasksShape(value)).toBe(false);
  });
});

describe("applyMasks", () => {
  const darkenSky: Mask = { name: "sky", shape: sky, adjustments: { exposure: -1.5 } };

  it("does nothing without masks, or with masks that adjust nothing", () => {
    expect(hasMasks([])).toBe(false);
    expect(hasMasks([{ ...darkenSky, adjustments: {} }])).toBe(false);
    const data = grey();
    applyMasks(data, WIDTH, HEIGHT, [{ ...darkenSky, adjustments: {} }]);
    expect(data).toEqual(grey());
  });

  it("adjusts where the mask reaches, in proportion, and leaves the rest and alpha alone", () => {
    const data = grey();
    applyMasks(data, WIDTH, HEIGHT, [darkenSky]);
    expect(at(data, 20, 0)).toBeLessThan(GREY);
    expect(at(data, 20, 5)).toBeGreaterThan(at(data, 20, 0));
    expect(at(data, 20, 25)).toBe(GREY);
    expect(Array.from({ length: WIDTH * HEIGHT }, (_unused, pixel) => data[pixel * 4 + 3]).every((alpha) => alpha === 200)).toBe(true);
  });

  it("never writes black on a hard-edged ellipse whose edge falls on pixel centres", () => {
    const data = new Uint8ClampedArray(4 * 1 * 4).fill(GREY);
    applyMasks(data, 4, 1, [{ name: "hard", shape: { ...face, rx: 0.125, ry: 0.125, feather: 0 }, adjustments: { exposure: 1 } }]);
    expect(Array.from(data).every((value) => value >= GREY)).toBe(true);
  });

  it("lays a mask's adjustments over what is already there, one mask after another", () => {
    const data = grey();
    applyMasks(data, WIDTH, HEIGHT, [darkenSky, { name: "again", shape: sky, adjustments: { exposure: -1.5 } }]);
    const once = grey();
    applyMasks(once, WIDTH, HEIGHT, [darkenSky]);
    expect(at(data, 20, 0)).toBeLessThan(at(once, 20, 0));
  });
});

describe("maskCoverage and masksInWholeFrame", () => {
  it("covers each pixel with the strongest mask there", () => {
    const coverage = maskCoverage(WIDTH, HEIGHT, [{ name: "sky", shape: sky, adjustments: {} }]);
    expect(coverage[20]).toBeCloseTo(maskWeight(sky, 20.5 / WIDTH, 0.5 / HEIGHT, WIDTH, HEIGHT), 6);
    expect(coverage[(HEIGHT - 1) * WIDTH]).toBe(0);
  });

  it("moves a mask set in a crop to the same spot of the whole frame", () => {
    const crop = { x: 0.25, y: 0.5, width: 0.5, height: 0.5 };
    const [moved] = masksInWholeFrame([{ name: "face", shape: face, adjustments: {} }], crop);
    expect(moved?.shape).toEqual({ ...face, cx: 0.5, cy: 0.75, rx: 0.1, ry: 0.1 });
    const [ramp] = masksInWholeFrame([{ name: "sky", shape: sky, adjustments: {} }], crop);
    expect(ramp?.shape).toEqual({ kind: "linear", x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.75 });
  });

  it("keeps the weight a pixel gets when the crop is edited", () => {
    const crop = { x: 0.1, y: 0.2, width: 0.6, height: 0.5 };
    const [moved] = masksInWholeFrame([{ name: "face", shape: { ...face, angle: 30, rx: 0.3 }, adjustments: {} }], crop);
    const cropWidth = WIDTH * crop.width;
    const cropHeight = HEIGHT * crop.height;
    const inCrop = maskWeight({ ...face, angle: 30, rx: 0.3 }, 0.4, 0.6, cropWidth, cropHeight);
    const inWhole = maskWeight(moved?.shape ?? face, crop.x + 0.4 * crop.width, crop.y + 0.6 * crop.height, WIDTH, HEIGHT);
    expect(inWhole).toBeCloseTo(inCrop, CLOSE);
  });
});

describe("brush masks", () => {
  const painted = brushShape(paintStroke(emptyAlpha(8, 6), [0.25, 0.5], [0.25, 0.5], { size: 20, softness: 0, erase: false }));

  it("keeps a brush the card painted, as it is", () => {
    const masks = [{ name: "face", shape: painted, adjustments: { exposure: 1 } }];
    expect(normalizeMasks(masks)).toEqual(masks);
    expect(isMasksShape(masks)).toBe(true);
  });

  it("writes runs a stored card split back as one, and so refuses the split form as stored", () => {
    const split = { name: "b", shape: { kind: "brush", columns: 2, rows: 2, alpha: "0x1,0x3" }, adjustments: {} };
    expect(normalizeMasks([split])[0]?.shape).toEqual({ kind: "brush", columns: 2, rows: 2, alpha: "0x4" });
    expect(isMasksShape([split])).toBe(false);
  });

  it.each([
    { kind: "brush", columns: 0, rows: 2, alpha: "0x0" },
    { kind: "brush", columns: 65, rows: 1, alpha: "0x65" },
    { kind: "brush", columns: 2.5, rows: 2, alpha: "0x5" },
    { kind: "brush", columns: 2, rows: 2, alpha: "0x5" },
    { kind: "brush", columns: 2, rows: 2 },
    { kind: "brush", columns: "2", rows: 2, alpha: "0x4" },
  ])("drops a brush it cannot read: %j", (shape) => {
    expect(normalizeMasks([{ name: "b", shape, adjustments: {} }])).toEqual([]);
  });

  it("weighs a brush by its painting, and moves it into the whole frame while the crop is edited", () => {
    expect(maskWeight(painted, 0.25, 0.5, WIDTH, HEIGHT)).toBe(1);
    expect(maskWeight(painted, 0.9, 0.1, WIDTH, HEIGHT)).toBe(0);
    const [moved] = masksInWholeFrame([{ name: "face", shape: painted, adjustments: {} }], { x: 0.5, y: 0, width: 0.5, height: 1 });
    expect(moved?.shape.kind).toBe("brush");
    if (!moved) return;
    expect(maskWeight(moved.shape, 0.5 + 0.25 * 0.5, 0.5, WIDTH, HEIGHT)).toBeGreaterThan(0.5);
    expect(maskWeight(moved.shape, 0.1, 0.5, WIDTH, HEIGHT)).toBe(0);
  });
});
