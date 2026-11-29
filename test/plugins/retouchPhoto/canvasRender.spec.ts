import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { coverScale, toRadians } from "../../../plugins/retouchPhoto/geometry";
import { paintPreview, saveFullResolution } from "../../../plugins/retouchPhoto/canvasRender";

vi.mock("../../../src/composables/grantedTab", () => ({ requestFileGrant: vi.fn() }));

const WIDTH_PX = 40;
const HEIGHT_PX = 20;
const GREY = 100;

type Call = { canvas: HTMLCanvasElement; op: string; args: unknown[] };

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
      data: new Uint8ClampedArray(width * height * 4).fill(GREY),
    }),
    imageSmoothingQuality: "low",
  };
}

function greyPixels(): ImageData {
  return { width: WIDTH_PX, height: HEIGHT_PX, data: new Uint8ClampedArray(WIDTH_PX * HEIGHT_PX * 4).fill(GREY), colorSpace: "srgb" };
}

const ops = (calls: Call[], canvas: HTMLCanvasElement) => calls.filter((call) => call.canvas === canvas).map((call) => call.op);

let calls: Call[];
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
  it.each([10, -7.5])("turns the edited frame by %s degrees about its centre, enlarged to cover it", (degrees) => {
    const canvas = document.createElement("canvas");
    paintPreview(canvas, greyPixels(), NEUTRAL_ADJUSTMENTS, { straighten: degrees }, false);
    expect([canvas.width, canvas.height]).toEqual([WIDTH_PX, HEIGHT_PX]);
    expect(ops(calls, canvas)).toEqual(["translate", "rotate", "scale", "drawImage"]);
    const byOp = Object.fromEntries(calls.filter((call) => call.canvas === canvas).map((call) => [call.op, call.args]));
    expect(byOp.translate).toEqual([WIDTH_PX / 2, HEIGHT_PX / 2]);
    expect(byOp.rotate).toEqual([toRadians(degrees)]);
    const scale = coverScale(WIDTH_PX, HEIGHT_PX, degrees);
    expect(byOp.scale).toEqual([scale, scale]);
    expect(byOp.drawImage?.slice(1)).toEqual([-WIDTH_PX / 2, -HEIGHT_PX / 2]);
  });

  it("puts an upright frame straight down, with the tone edit applied", () => {
    const canvas = document.createElement("canvas");
    paintPreview(canvas, greyPixels(), { ...NEUTRAL_ADJUSTMENTS, exposure: 1 }, { straighten: 0 }, false);
    expect(ops(calls, canvas)).toEqual(["putImageData"]);
    expect(firstRedPut()).toBeGreaterThan(GREY);
  });

  it("shows the untouched original, neither toned nor turned", () => {
    const canvas = document.createElement("canvas");
    paintPreview(canvas, greyPixels(), { ...NEUTRAL_ADJUSTMENTS, exposure: 1 }, { straighten: 12 }, true);
    expect(ops(calls, canvas)).toEqual(["putImageData"]);
    expect(firstRedPut()).toBe(GREY);
  });
});

describe("saveFullResolution", () => {
  it("tones and turns the full-size photo the same way and downloads it at the photo's own size", async () => {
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
    await saveFullResolution(image, { ...NEUTRAL_ADJUSTMENTS, exposure: 1 }, { straighten: -3 }, "a-retouched.jpg");
    expect(firstRedPut()).toBeGreaterThan(GREY);
    expect(calls.find((call) => call.op === "rotate")?.args).toEqual([toRadians(-3)]);
    expect(calls.find((call) => call.op === "scale")?.args).toEqual([coverScale(WIDTH_PX, HEIGHT_PX, -3), coverScale(WIDTH_PX, HEIGHT_PX, -3)]);
    expect(blobs).toEqual([`image/jpeg ${WIDTH_PX}x${HEIGHT_PX}`]);
  });
});
