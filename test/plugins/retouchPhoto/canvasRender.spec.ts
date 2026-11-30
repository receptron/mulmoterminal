import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { coverScale, NEUTRAL_GEOMETRY, onScreen, QUARTER_TURNS, toRadians, turnedOnScreen, type Geometry } from "../../../plugins/retouchPhoto/geometry";
import { mirrorCropHorizontally, mirrorCropVertically, turnCrop, type CropRect } from "../../../plugins/retouchPhoto/crop";
import { paintMaskOverlay, paintPreview, saveFullResolution } from "../../../plugins/retouchPhoto/canvasRender";

vi.mock("../../../src/composables/grantedTab", () => ({ requestFileGrant: vi.fn() }));

const WIDTH_PX = 40;
const HEIGHT_PX = 20;
const GREY = 100;

type Call = { canvas: HTMLCanvasElement; op: string; args: unknown[] };

/** What the stand-in context reads back from a canvas; flat grey unless a test sets a pattern. */
const imageSource: { pattern: ((width: number, height: number) => Uint8ClampedArray) | null } = { pattern: null };

/** A 2D context that records what is drawn on which canvas; jsdom has no canvas of its own. */
function recordingContexts(calls: Call[]) {
  return function getContext(this: HTMLCanvasElement) {
    return recordingContext(this, calls);
  };
}

function recordingContext(canvas: HTMLCanvasElement, calls: Call[]) {
  const record =
    (op: string) =>
    (...args: unknown[]) => {
      calls.push({ canvas, op, args });
    };
  return {
    translate: record("translate"),
    rotate: record("rotate"),
    scale: record("scale"),
    drawImage: record("drawImage"),
    putImageData: record("putImageData"),
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      width,
      height,
      data: imageSource.pattern ? imageSource.pattern(width, height) : new Uint8ClampedArray(width * height * 4).fill(GREY),
    }),
    imageSmoothingQuality: "low",
  };
}

function greyPixels(): ImageData {
  return { width: WIDTH_PX, height: HEIGHT_PX, data: new Uint8ClampedArray(WIDTH_PX * HEIGHT_PX * 4).fill(GREY), colorSpace: "srgb" };
}

const ops = (calls: Call[], canvas: HTMLCanvasElement) => calls.filter((call) => call.canvas === canvas).map((call) => call.op);

let calls: Call[];

type Point = [number, number];
/** A 2D affine matrix [a, b, c, d, e, f], as canvas uses: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const multiply = ([a, b, c, d, e, f]: Matrix, [a2, b2, c2, d2, e2, f2]: Matrix): Matrix => [
  a * a2 + c * b2,
  b * a2 + d * b2,
  a * c2 + c * d2,
  b * c2 + d * d2,
  a * e2 + c * f2 + e,
  b * e2 + d * f2 + f,
];

const numbers = (args: unknown[]): number[] => args.filter((arg): arg is number => typeof arg === "number");

function opMatrix(op: string, args: unknown[]): Matrix {
  const [first = 0, second = 0] = numbers(args);
  if (op === "translate") return [1, 0, 0, 1, first, second];
  if (op === "scale") return [first, 0, 0, second, 0, 0];
  if (op === "rotate") return [Math.cos(first), Math.sin(first), -Math.sin(first), Math.cos(first), 0, 0];
  return IDENTITY;
}

/** Where the source photo's pixel `point` ends up on `canvas`, by replaying the transform the code set before drawing. */
function landing(canvas: HTMLCanvasElement, [x, y]: Point): Point {
  const own = calls.filter((call) => call.canvas === canvas);
  const matrix = own.reduce<Matrix>((current, call) => multiply(current, opMatrix(call.op, call.args)), IDENTITY);
  const draw = own.find((call) => call.op === "drawImage");
  const [offsetX = 0, offsetY = 0] = draw ? numbers(draw.args) : [];
  const [a, b, c, d, e, f] = matrix;
  const u = x + offsetX;
  const v = y + offsetY;
  return [a * u + c * v + e, b * u + d * v + f];
}

const near = ([x, y]: Point): Point => [Math.round(x * 1000) / 1000 + 0, Math.round(y * 1000) / 1000 + 0];

function painted(geometry: Partial<Geometry>): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  paintPreview(canvas, greyPixels(), { adjustments: NEUTRAL_ADJUSTMENTS, filter: null, masks: [] }, { ...NEUTRAL_GEOMETRY, ...geometry }, false);
  return canvas;
}
const originalGetContext = HTMLCanvasElement.prototype.getContext;

const isPixels = (value: unknown): value is { data: Uint8ClampedArray } =>
  typeof value === "object" && value !== null && "data" in value && value.data instanceof Uint8ClampedArray;

/** The first red value of the frame handed to `putImageData`. */
function firstRedPut(): number | undefined {
  const frame = calls.find((call) => call.op === "putImageData")?.args[0];
  return isPixels(frame) ? frame.data[0] : undefined;
}

beforeEach(() => {
  calls = [];
  imageSource.pattern = null;
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: recordingContexts(calls), configurable: true });
  vi.stubGlobal(
    "ImageData",
    class {
      data: Uint8ClampedArray;
      width: number;
      height: number;
      constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data;
        this.width = width;
        this.height = height;
      }
    },
  );
});

afterEach(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: originalGetContext, configurable: true });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("paintPreview", () => {
  it.each([10, -7.5])("turns the edited frame by %s degrees about its centre, enlarged just enough to cover it", (degrees) => {
    const canvas = painted({ straighten: degrees });
    expect([canvas.width, canvas.height]).toEqual([WIDTH_PX, HEIGHT_PX]);
    expect(near(landing(canvas, [WIDTH_PX / 2, HEIGHT_PX / 2]))).toEqual([WIDTH_PX / 2, HEIGHT_PX / 2]);
    const scale = coverScale(WIDTH_PX, HEIGHT_PX, degrees);
    const [topX, topY] = landing(canvas, [WIDTH_PX / 2, 0]);
    const radians = toRadians(degrees);
    expect(topX).toBeCloseTo(WIDTH_PX / 2 + (HEIGHT_PX / 2) * scale * Math.sin(radians), 9);
    expect(topY).toBeCloseTo(HEIGHT_PX / 2 - (HEIGHT_PX / 2) * scale * Math.cos(radians), 9);
  });

  // Where the source photo's top-left pixel lands: the orientation each control promises, in the output frame.
  it.each<[string, Partial<Geometry>, [number, number], Point]>([
    ["a quarter turn clockwise", { rotate: 90 }, [HEIGHT_PX, WIDTH_PX], [HEIGHT_PX, 0]],
    ["a half turn", { rotate: 180 }, [WIDTH_PX, HEIGHT_PX], [WIDTH_PX, HEIGHT_PX]],
    ["three quarter turns", { rotate: 270 }, [HEIGHT_PX, WIDTH_PX], [0, WIDTH_PX]],
    ["a horizontal flip", { flipHorizontal: true }, [WIDTH_PX, HEIGHT_PX], [WIDTH_PX, 0]],
    ["a vertical flip", { flipVertical: true }, [WIDTH_PX, HEIGHT_PX], [0, HEIGHT_PX]],
    ["both flips", { flipHorizontal: true, flipVertical: true }, [WIDTH_PX, HEIGHT_PX], [WIDTH_PX, HEIGHT_PX]],
    ["a quarter turn, then a horizontal flip of what that shows", { rotate: 90, flipHorizontal: true }, [HEIGHT_PX, WIDTH_PX], [0, 0]],
    ["a quarter turn, then a vertical flip of what that shows", { rotate: 90, flipVertical: true }, [HEIGHT_PX, WIDTH_PX], [HEIGHT_PX, WIDTH_PX]],
  ])("draws %s", (_label, geometry, size, topLeft) => {
    const canvas = painted(geometry);
    expect([canvas.width, canvas.height]).toEqual(size);
    expect(near(landing(canvas, [0, 0]))).toEqual(topLeft);
  });

  it("straightens the photo as it looks after the quarter turn, still covering the turned frame", () => {
    const canvas = painted({ rotate: 90, straighten: 5 });
    const scale = coverScale(HEIGHT_PX, WIDTH_PX, 5);
    const [x, y] = landing(canvas, [0, HEIGHT_PX / 2]);
    const radians = toRadians(5);
    expect(x).toBeCloseTo(HEIGHT_PX / 2 + (WIDTH_PX / 2) * scale * Math.sin(radians), 9);
    expect(y).toBeCloseTo(WIDTH_PX / 2 - (WIDTH_PX / 2) * scale * Math.cos(radians), 9);
  });

  it("puts an untransformed frame straight down, with the tone edit applied", () => {
    const canvas = document.createElement("canvas");
    paintPreview(canvas, greyPixels(), { adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 1 }, filter: null, masks: [] }, NEUTRAL_GEOMETRY, false);
    expect(ops(calls, canvas)).toEqual(["putImageData"]);
    expect(firstRedPut()).toBeGreaterThan(GREY);
  });

  it("lays the filter over the adjustments, scaled by its intensity", () => {
    const warmthAt = (intensity: number) => {
      calls.length = 0;
      paintPreview(
        document.createElement("canvas"),
        greyPixels(),
        { adjustments: NEUTRAL_ADJUSTMENTS, filter: { name: "warm", intensity }, masks: [] },
        NEUTRAL_GEOMETRY,
        false,
      );
      const frame = calls.find((call) => call.op === "putImageData")?.args[0];
      return isPixels(frame) ? (frame.data[0] ?? 0) - (frame.data[2] ?? 0) : Number.NaN;
    };
    expect(warmthAt(0)).toBe(0);
    expect(warmthAt(50)).toBeGreaterThan(0);
    expect(warmthAt(100)).toBeGreaterThan(warmthAt(50));
  });

  it("puts vignette and grain on the finished frame, after the geometry, and only when there are any", () => {
    const plain = document.createElement("canvas");
    paintPreview(plain, greyPixels(), { adjustments: NEUTRAL_ADJUSTMENTS, filter: null, masks: [] }, NEUTRAL_GEOMETRY, false);
    expect(ops(calls, plain)).toEqual(["putImageData"]);
    const vignetted = document.createElement("canvas");
    paintPreview(
      vignetted,
      greyPixels(),
      { adjustments: { ...NEUTRAL_ADJUSTMENTS, vignette: -50 }, filter: null, masks: [] },
      { ...NEUTRAL_GEOMETRY, rotate: 90 },
      false,
    );
    expect(ops(calls, vignetted)).toEqual(["translate", "translate", "scale", "rotate", "scale", "rotate", "drawImage", "putImageData"]);
    const finished = calls.filter((call) => call.canvas === vignetted && call.op === "putImageData").at(-1)?.args[0];
    expect(isPixels(finished) && finished.data[0]).toBeLessThan(GREY);
  });

  it("runs detail on the finished frame too, after the geometry", () => {
    const EDGE_DARK = 60;
    const EDGE_LIGHT = 180;
    imageSource.pattern = (width, height) => {
      const data = new Uint8ClampedArray(width * height * 4);
      Array.from({ length: width * height }, (_unused, index) => {
        const value = index % width < width / 2 ? EDGE_DARK : EDGE_LIGHT;
        data.set([value, value, value, 255], index * 4);
      });
      return data;
    };
    const sharpened = document.createElement("canvas");
    paintPreview(
      sharpened,
      greyPixels(),
      { adjustments: { ...NEUTRAL_ADJUSTMENTS, sharpness: 50 }, filter: null, masks: [] },
      { ...NEUTRAL_GEOMETRY, rotate: 90 },
      false,
    );
    expect(ops(calls, sharpened).at(-1)).toBe("putImageData");
    expect(ops(calls, sharpened).indexOf("drawImage")).toBeLessThan(ops(calls, sharpened).lastIndexOf("putImageData"));
    const finished = calls.filter((call) => call.canvas === sharpened && call.op === "putImageData").at(-1)?.args[0];
    const darkBeside = isPixels(finished) ? Math.min(...Array.from(finished.data).filter((_value, index) => index % 4 === 0)) : Number.NaN;
    expect(darkBeside).toBeLessThan(EDGE_DARK);
  });

  it("blurs outside the tilt-shift band on the finished frame", () => {
    const DARK = 40;
    const LIGHT = 220;
    imageSource.pattern = (width, height) => {
      const data = new Uint8ClampedArray(width * height * 4);
      Array.from({ length: width * height }, (_unused, index) => {
        const value = (index % width) % 2 === 0 ? DARK : LIGHT;
        data.set([value, value, value, 255], index * 4);
      });
      return data;
    };
    const shifted = document.createElement("canvas");
    paintPreview(shifted, greyPixels(), { adjustments: { ...NEUTRAL_ADJUSTMENTS, tiltShift: 100 }, filter: null, masks: [] }, NEUTRAL_GEOMETRY, false);
    const finished = calls.filter((call) => call.canvas === shifted && call.op === "putImageData").at(-1)?.args[0];
    const topRowStep = isPixels(finished) ? Math.abs((finished.data[0] ?? 0) - (finished.data[4] ?? 0)) : Number.NaN;
    expect(topRowStep).toBeLessThan(LIGHT - DARK);
  });

  it("corrects perspective in a pixel pass on the turned photo, leaving the canvas no turn of its own", () => {
    const corrected = painted({ rotate: 90, perspectiveVertical: 50 });
    expect([corrected.width, corrected.height]).toEqual([HEIGHT_PX, WIDTH_PX]);
    const turns = calls.filter((call) => call.canvas === corrected && call.op === "rotate").map((call) => call.args[0]);
    expect(turns.every((radians) => radians === 0)).toBe(true);
    const holding = calls.find((call) => call.op === "putImageData" && call.canvas !== corrected)?.args[0];
    expect(isPixels(holding) ? holding.data.length : 0).toBe(WIDTH_PX * HEIGHT_PX * 4);
  });

  it("applies the masks on the finished frame, before the rest of the finishing passes", () => {
    const masked = document.createElement("canvas");
    const sky = { name: "sky", shape: { kind: "linear" as const, x1: 0.5, y1: 0, x2: 0.5, y2: 1 }, adjustments: { exposure: -2 } };
    paintPreview(masked, greyPixels(), { adjustments: NEUTRAL_ADJUSTMENTS, filter: null, masks: [sky] }, NEUTRAL_GEOMETRY, false);
    const finished = calls.filter((call) => call.canvas === masked && call.op === "putImageData").at(-1)?.args[0];
    expect(isPixels(finished) ? finished.data[0] : Number.NaN).toBeLessThan(GREY);
  });

  it("paints the mask overlay at the preview's size, red where a mask reaches", () => {
    const overlay = document.createElement("canvas");
    paintMaskOverlay(overlay, 10, 6, [{ name: "sky", shape: { kind: "linear", x1: 0.5, y1: 0, x2: 0.5, y2: 1 }, adjustments: {} }]);
    expect([overlay.width, overlay.height]).toEqual([10, 6]);
    const painted = calls.find((call) => call.canvas === overlay && call.op === "putImageData")?.args[0];
    const alphaAt = (pixel: number) => (isPixels(painted) ? (painted.data[pixel * 4 + 3] ?? 0) : Number.NaN);
    expect(alphaAt(0)).toBeGreaterThan(alphaAt(50));
    expect(isPixels(painted) ? painted.data[0] : 0).toBe(255);
  });

  it("shows the untouched original, neither toned, filtered, turned nor flipped", () => {
    const canvas = document.createElement("canvas");
    paintPreview(
      canvas,
      greyPixels(),
      { adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 1 }, filter: { name: "warm", intensity: 100 }, masks: [] },
      { ...NEUTRAL_GEOMETRY, straighten: 12, rotate: 90, flipHorizontal: true, flipVertical: true, crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } },
      true,
    );
    expect([canvas.width, canvas.height]).toEqual([WIDTH_PX, HEIGHT_PX]);
    expect(ops(calls, canvas)).toEqual(["putImageData"]);
    expect(firstRedPut()).toBe(GREY);
  });
});

const EVERY_ORIENTATION: Geometry[] = QUARTER_TURNS.flatMap((rotate) =>
  [false, true].flatMap((flipHorizontal) => [false, true].map((flipVertical) => ({ ...NEUTRAL_GEOMETRY, rotate, flipHorizontal, flipVertical }))),
);

/** The on-screen angle from `before` to `after` (positive is clockwise on a y-down canvas), each taken from the frame's centre. */
function screenAngle(before: Point, after: Point, centre: Point): number {
  const [ax, ay] = [before[0] - centre[0], before[1] - centre[1]];
  const [bx, by] = [after[0] - centre[0], after[1] - centre[1]];
  return Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
}

describe("the on-screen controls, under every quarter turn and flip", () => {
  const label = (geometry: Geometry) => `rotate ${geometry.rotate}, flips ${geometry.flipHorizontal}/${geometry.flipVertical}`;

  it.each(EVERY_ORIENTATION.map((geometry) => [label(geometry), geometry] as const))(
    "rotate right turns %s a quarter clockwise on screen",
    (_label, geometry) => {
      const before = painted(geometry);
      const beforeCorner = landing(before, [0, 0]);
      const after = painted({ ...geometry, rotate: turnedOnScreen(geometry, 1) });
      // A quarter turn clockwise takes a point (x, y) of a W x H frame to (H - y, x) in the turned H x W frame.
      expect(near(landing(after, [0, 0]))).toEqual(near([before.height - beforeCorner[1], beforeCorner[0]]));
    },
  );

  it.each(EVERY_ORIENTATION.map((geometry) => [label(geometry), geometry] as const))(
    "a positive slider value straightens %s clockwise on screen",
    (_label, geometry) => {
      const level = painted(geometry);
      const point: Point = [WIDTH_PX / 4, HEIGHT_PX / 4];
      const levelLanding = landing(level, point);
      const tilted = painted({ ...geometry, straighten: onScreen(geometry, 5) });
      const centre: Point = [tilted.width / 2, tilted.height / 2];
      expect(screenAngle(levelLanding, landing(tilted, point), centre)).toBeCloseTo(toRadians(5), 9);
    },
  );
});

// Its pixel edges fall on whole pixels in both a 40 x 20 and a 20 x 40 frame, before and after a turn.
const CROP: CropRect = { x: 0.1, y: 0.2, width: 0.5, height: 0.5 };

describe("the crop", () => {
  it("cuts the crop out of the turned frame, at the crop's pixel size", () => {
    const whole = painted({ rotate: 90 });
    const cut = painted({ rotate: 90, crop: CROP });
    expect([cut.width, cut.height]).toEqual([HEIGHT_PX / 2, WIDTH_PX / 2]);
    const [x, y] = landing(whole, [3, 7]);
    expect(near(landing(cut, [3, 7]))).toEqual(near([x - CROP.x * HEIGHT_PX, y - CROP.y * WIDTH_PX]));
  });

  const label = (geometry: Geometry) => `rotate ${geometry.rotate}, flips ${geometry.flipHorizontal}/${geometry.flipVertical}`;
  const cases = EVERY_ORIENTATION.map((geometry) => [label(geometry), { ...geometry, crop: CROP }] as const);

  it.each(cases)("keeps the same part of the photo when %s turns right", (_label, geometry) => {
    const before = painted(geometry);
    const [x, y] = landing(before, [3, 7]);
    const after = painted({ ...geometry, rotate: turnedOnScreen(geometry, 1), crop: turnCrop(geometry.crop, 1) });
    expect(near(landing(after, [3, 7]))).toEqual(near([before.height - y, x]));
  });

  it.each(cases)("keeps the same part of the photo when %s flips either way", (_label, geometry) => {
    const before = painted(geometry);
    const [x, y] = landing(before, [3, 7]);
    const horizontal = painted({ ...geometry, flipHorizontal: !geometry.flipHorizontal, crop: mirrorCropHorizontally(geometry.crop) });
    const vertical = painted({ ...geometry, flipVertical: !geometry.flipVertical, crop: mirrorCropVertically(geometry.crop) });
    expect(near(landing(horizontal, [3, 7]))).toEqual(near([before.width - x, y]));
    expect(near(landing(vertical, [3, 7]))).toEqual(near([x, before.height - y]));
  });
});

describe("saveFullResolution", () => {
  it("edits the full-size photo the same way as the preview and downloads it at the turned, cropped size", async () => {
    const image = document.createElement("img");
    Object.defineProperty(image, "naturalWidth", { value: WIDTH_PX });
    Object.defineProperty(image, "naturalHeight", { value: HEIGHT_PX });
    const blobs: string[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, callback, type) {
      blobs.push(`${type} ${this.width}x${this.height}`);
      callback(new Blob(["x"]));
    });
    vi.stubGlobal("URL", { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const geometry: Geometry = {
      ...NEUTRAL_GEOMETRY,
      straighten: -3,
      rotate: 90,
      flipHorizontal: true,
      flipVertical: false,
      crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 },
    };
    await saveFullResolution(
      image,
      { adjustments: { ...NEUTRAL_ADJUSTMENTS, exposure: 1, vignette: -50 }, filter: null, masks: [] },
      geometry,
      "a-retouched.jpg",
    );
    expect(firstRedPut()).toBeGreaterThan(GREY);
    const output = calls.find((call) => call.op === "drawImage" && call.canvas.width === HEIGHT_PX / 2)?.canvas;
    expect(output).toBeDefined();
    expect(
      calls
        .filter((call) => call.canvas === output)
        .map((call) => call.op)
        .at(-1),
    ).toBe("putImageData");
    const preview = painted(geometry);
    if (output) expect(near(landing(output, [0, 0]))).toEqual(near(landing(preview, [0, 0])));
    // The turned frame is 20 x 40; half of each side is kept.
    expect(blobs).toEqual([`image/jpeg ${HEIGHT_PX / 2}x${WIDTH_PX / 2}`]);
  });
});
