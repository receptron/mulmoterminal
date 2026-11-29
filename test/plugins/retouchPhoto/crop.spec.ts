import { describe, it, expect } from "vitest";
import {
  aspectRatio,
  CROP_ASPECTS,
  cropPixels,
  dragCrop,
  fitAspect,
  FULL_FRAME,
  isCropShape,
  isFullFrame,
  MIN_CROP_FRACTION,
  mirrorCropHorizontally,
  mirrorCropVertically,
  normalizeCrop,
  turnCrop,
  type CropHandle,
  type CropRect,
} from "../../../plugins/retouchPhoto/crop";

const SEED = 20261201;
const CASES = 3000;
const MAX_EDGE_PX = 6000;
const MAX_DRAG = 1.5;
const CLOSE = 9;

function lcg(seed: number): () => number {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (Math.imul(state.value, 1664525) + 1013904223) >>> 0;
    return state.value / 2 ** 32;
  };
}

const HANDLES: readonly CropHandle[] = ["move", "nw", "ne", "sw", "se"];
const LOCKED_ASPECTS = CROP_ASPECTS.filter((aspect) => aspect.ratio !== null).map((aspect) => aspect.name);

type DragCase = {
  frameWidth: number;
  frameHeight: number;
  rect: CropRect;
  handle: CropHandle;
  dx: number;
  dy: number;
  aspect: (typeof LOCKED_ASPECTS)[number] | null;
};

const achievableOrFree = (testCase: DragCase): boolean => testCase.aspect === null || achievable(testCase);

function generatedDrags(): DragCase[] {
  const random = lcg(SEED);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  return Array.from({ length: CASES }, () => {
    const frameWidth = 1 + Math.floor(random() * MAX_EDGE_PX);
    const frameHeight = 1 + Math.floor(random() * MAX_EDGE_PX);
    const aspect = random() < 0.5 ? null : pick(LOCKED_ASPECTS);
    const ratio = aspect === null ? null : aspectRatio(aspect, frameWidth, frameHeight);
    const rect = ratio === null ? normalizeCrop({ x: random(), y: random(), width: random(), height: random() }) : fitAspect(ratio, frameWidth, frameHeight);
    return { frameWidth, frameHeight, rect, handle: pick(HANDLES), dx: (random() * 2 - 1) * MAX_DRAG, dy: (random() * 2 - 1) * MAX_DRAG, aspect };
  });
}

function dragged(testCase: DragCase): CropRect {
  const ratio = testCase.aspect === null ? null : aspectRatio(testCase.aspect, testCase.frameWidth, testCase.frameHeight);
  const lock = ratio === null ? null : { ratio, frameWidth: testCase.frameWidth, frameHeight: testCase.frameHeight };
  return dragCrop(testCase.rect, testCase.handle, testCase.dx, testCase.dy, lock);
}

/** Whether the locked ratio fits this frame with both sides at least the minimum. */
function achievable(testCase: DragCase): boolean {
  const ratio = aspectRatio(testCase.aspect ?? "free", testCase.frameWidth, testCase.frameHeight) ?? 1;
  const widthPerHeight = (ratio * testCase.frameHeight) / testCase.frameWidth;
  return widthPerHeight >= MIN_CROP_FRACTION && 1 / widthPerHeight >= MIN_CROP_FRACTION;
}

/** The corner a corner drag must leave where it was. */
function anchor(rect: CropRect, handle: CropHandle): [number, number] {
  return [handle.endsWith("e") ? rect.x : rect.x + rect.width, handle.startsWith("s") ? rect.y : rect.y + rect.height];
}

describe(`dragCrop over ${CASES} generated drags (seed ${SEED})`, () => {
  const cases = generatedDrags();

  it("always leaves a crop inside the frame and at least the minimum size", () => {
    expect(cases.filter((testCase) => !isCropShape(dragged(testCase)))).toEqual([]);
  });

  it("keeps the opposite corner where it was, or the size when moving", () => {
    const broken = cases.filter(achievableOrFree).filter((testCase) => {
      const after = dragged(testCase);
      if (testCase.handle === "move") return Math.abs(after.width - testCase.rect.width) > 1e-12 || Math.abs(after.height - testCase.rect.height) > 1e-12;
      const [beforeX, beforeY] = anchor(testCase.rect, testCase.handle);
      const [afterX, afterY] = anchor(after, testCase.handle);
      return Math.abs(afterX - beforeX) > 1e-12 || Math.abs(afterY - beforeY) > 1e-12;
    });
    expect(broken).toEqual([]);
  });

  it("answers a vertical-only corner drag under a lock, in the direction dragged", () => {
    const vertical = cases
      .filter((testCase) => testCase.aspect !== null && testCase.handle !== "move" && achievable(testCase))
      .map((testCase) => ({ ...testCase, dx: 0 }));
    const wrongWay = vertical.filter((testCase) => {
      const grown = dragged(testCase).height - testCase.rect.height;
      const outward = testCase.handle.startsWith("s") ? testCase.dy : -testCase.dy;
      return grown * outward < -1e-12;
    });
    // A locked crop starts as large as the frame allows, so only an inward drag is sure to have room to act.
    const inward = vertical.filter((testCase) => (testCase.handle.startsWith("s") ? testCase.dy : -testCase.dy) < 0);
    const ignored = inward.filter((testCase) => dragged(testCase).height >= testCase.rect.height);
    expect(wrongWay).toEqual([]);
    expect(inward.length).toBeGreaterThan(CASES / 10);
    expect(ignored).toEqual([]);
  });

  it("keeps a locked aspect ratio, in pixels, wherever the frame can hold it at the minimum size", () => {
    const checked: DragCase[] = [];
    const broken = cases
      .filter((testCase) => testCase.aspect !== null && achievable(testCase))
      .map((testCase) => {
        checked.push(testCase);
        return testCase;
      })
      .filter((testCase) => {
        const after = dragged(testCase);
        const ratio = aspectRatio(testCase.aspect ?? "free", testCase.frameWidth, testCase.frameHeight) ?? 1;
        return Math.abs((after.width * testCase.frameWidth) / (after.height * testCase.frameHeight) / ratio - 1) > 1e-9;
      });
    expect(broken).toEqual([]);
    expect(checked.length).toBeGreaterThan(CASES / 4);
  });
});

describe("dragCrop", () => {
  const start: CropRect = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };

  it.each<[CropHandle, number, number, CropRect]>([
    ["se", 0.1, 0.05, { x: 0.2, y: 0.2, width: 0.5, height: 0.45 }],
    ["nw", 0.1, 0.05, { x: 0.3, y: 0.25, width: 0.3, height: 0.35 }],
    ["ne", 0.1, -0.1, { x: 0.2, y: 0.1, width: 0.5, height: 0.5 }],
    ["sw", -0.3, 0.1, { x: 0, y: 0.2, width: 0.6, height: 0.5 }],
    ["move", 0.9, -0.9, { x: 0.6, y: 0, width: 0.4, height: 0.4 }],
  ])("drags %s by (%s, %s)", (handle, dx, dy, expected) => {
    const after = dragCrop(start, handle, dx, dy, null);
    (["x", "y", "width", "height"] as const).forEach((field) => expect(after[field], field).toBeCloseTo(expected[field], CLOSE));
  });

  const wide = { ratio: 16 / 9, frameWidth: 1600, frameHeight: 900 };

  it.each<[string, CropHandle, number, number]>([
    ["down on the bottom-right corner grows it", "se", 0, 0.2],
    ["up on the bottom-right corner shrinks it", "se", 0, -0.2],
    ["up on the top-left corner grows it", "nw", 0, -0.1],
    ["right on the bottom-right corner grows it", "se", 0.1, 0],
  ])("under a lock, a drag only %s, keeping the ratio", (_label, handle, dx, dy) => {
    const start = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
    const after = dragCrop(start, handle, dx, dy, wide);
    const outward = handle === "se" ? dx + dy : -(dx + dy);
    expect(Math.sign(after.width - start.width)).toBe(Math.sign(outward));
    expect((after.width * wide.frameWidth) / (after.height * wide.frameHeight)).toBeCloseTo(wide.ratio, CLOSE);
  });

  it("stops at the minimum size rather than turning inside out", () => {
    expect(dragCrop(start, "se", -5, -5, null)).toEqual({ x: 0.2, y: 0.2, width: MIN_CROP_FRACTION, height: MIN_CROP_FRACTION });
  });
});

describe("normalizeCrop and isCropShape", () => {
  it.each([
    ["nothing", undefined, FULL_FRAME],
    ["a string", "x", FULL_FRAME],
    ["a missing field", { x: 0, y: 0, width: 1 }, FULL_FRAME],
    ["a NaN", { x: Number.NaN, y: 0, width: 1, height: 1 }, FULL_FRAME],
    ["a crop in range", { x: 0.1, y: 0.2, width: 0.5, height: 0.6 }, { x: 0.1, y: 0.2, width: 0.5, height: 0.6 }],
    ["a crop past the right edge", { x: 0.8, y: 0, width: 0.5, height: 1 }, { x: 0.5, y: 0, width: 0.5, height: 1 }],
    ["a tiny crop", { x: 0, y: 0, width: 0, height: 0.01 }, { x: 0, y: 0, width: MIN_CROP_FRACTION, height: MIN_CROP_FRACTION }],
    ["a crop larger than the frame", { x: -1, y: -1, width: 3, height: 3 }, FULL_FRAME],
  ])("turns %s into a crop inside the frame", (_label, raw, expected) => {
    const crop = normalizeCrop(raw);
    expect(crop).toEqual(expected);
    expect(isCropShape(crop)).toBe(true);
  });

  it.each([
    ["the whole frame", FULL_FRAME, true],
    ["thirds added up in floating point", { x: 1 / 3, y: 0, width: 2 / 3, height: 1 }, true],
    ["past the right edge", { x: 0.6, y: 0, width: 0.5, height: 1 }, false],
    ["below the minimum", { x: 0, y: 0, width: 0.01, height: 1 }, false],
    ["a negative corner", { x: -0.1, y: 0, width: 0.5, height: 1 }, false],
    ["a missing field", { x: 0, y: 0, width: 1 }, false],
    ["a string field", { x: "0", y: 0, width: 1, height: 1 }, false],
    ["not an object", 1, false],
  ])("judges %s", (_label, value, expected) => {
    expect(isCropShape(value)).toBe(expected);
  });
});

describe("cropPixels", () => {
  it.each<[CropRect, number, number, { x: number; y: number; width: number; height: number }]>([
    [FULL_FRAME, 900, 600, { x: 0, y: 0, width: 900, height: 600 }],
    [{ x: 1 / 6, y: 0, width: 2 / 3, height: 1 }, 900, 600, { x: 150, y: 0, width: 600, height: 600 }],
    [{ x: 0.95, y: 0.95, width: 0.05, height: 0.05 }, 10, 10, { x: 9, y: 9, width: 1, height: 1 }],
    [{ x: 0.95, y: 0, width: 0.05, height: 1 }, 1, 1, { x: 0, y: 0, width: 1, height: 1 }],
  ])("cuts %j from %sx%s as %j", (rect, width, height, expected) => {
    expect(cropPixels(rect, width, height)).toEqual(expected);
  });
});

describe(`cropPixels over ${CASES} generated crops and frames down to one pixel (seed ${SEED})`, () => {
  it("stays inside the frame and is never empty", () => {
    const random = lcg(SEED + 1);
    const SMALL_EDGE_PX = 20;
    const outside = Array.from({ length: CASES }, () => {
      const frameWidth = 1 + Math.floor(random() * (random() < 0.5 ? SMALL_EDGE_PX : MAX_EDGE_PX));
      const frameHeight = 1 + Math.floor(random() * (random() < 0.5 ? SMALL_EDGE_PX : MAX_EDGE_PX));
      const rect = normalizeCrop({ x: random(), y: random(), width: random(), height: random() });
      return { frameWidth, frameHeight, rect, pixels: cropPixels(rect, frameWidth, frameHeight) };
    }).filter(
      ({ frameWidth, frameHeight, pixels }) =>
        pixels.x < 0 || pixels.y < 0 || pixels.width < 1 || pixels.height < 1 || pixels.x + pixels.width > frameWidth || pixels.y + pixels.height > frameHeight,
    );
    expect(outside).toEqual([]);
  });
});

describe("turning and mirroring a crop", () => {
  const rect: CropRect = { x: 0.1, y: 0.2, width: 0.3, height: 0.5 };
  const ROUNDING = 10 ** CLOSE;
  const rounded = (crop: CropRect): CropRect => ({
    x: Math.round(crop.x * ROUNDING) / ROUNDING,
    y: Math.round(crop.y * ROUNDING) / ROUNDING,
    width: Math.round(crop.width * ROUNDING) / ROUNDING,
    height: Math.round(crop.height * ROUNDING) / ROUNDING,
  });

  it("turns a quarter clockwise as the frame does", () => {
    expect(rounded(turnCrop(rect, 1))).toEqual(rounded({ x: 0.3, y: 0.1, width: 0.5, height: 0.3 }));
  });

  it("comes back after four quarter turns either way, and after one each way", () => {
    expect(rounded(turnCrop(turnCrop(turnCrop(turnCrop(rect, 1), 1), 1), 1))).toEqual(rounded(rect));
    expect(rounded(turnCrop(turnCrop(rect, 1), -1))).toEqual(rounded(rect));
    expect(rounded(turnCrop(turnCrop(rect, -1), 1))).toEqual(rounded(rect));
  });

  it("mirrors, and comes back when mirrored again", () => {
    expect(rounded(mirrorCropHorizontally(rect))).toEqual(rounded({ x: 0.6, y: 0.2, width: 0.3, height: 0.5 }));
    expect(rounded(mirrorCropVertically(rect))).toEqual(rounded({ x: 0.1, y: 0.3, width: 0.3, height: 0.5 }));
    expect(rounded(mirrorCropHorizontally(mirrorCropHorizontally(rect)))).toEqual(rounded(rect));
    expect(rounded(mirrorCropVertically(mirrorCropVertically(rect)))).toEqual(rounded(rect));
  });

  it("keeps the whole frame whole", () => {
    expect(isFullFrame(turnCrop(FULL_FRAME, 1))).toBe(true);
    expect(isFullFrame(mirrorCropHorizontally(FULL_FRAME))).toBe(true);
  });
});

describe("fitAspect and aspectRatio", () => {
  it.each(CROP_ASPECTS.filter((aspect) => aspect.ratio !== null).map((aspect) => aspect.name))("fits the largest centred %s crop", (name) => {
    [
      [3000, 2000],
      [2000, 3000],
      [1000, 1000],
    ].forEach(([width, height]) => {
      const ratio = aspectRatio(name, width, height) ?? 1;
      const crop = fitAspect(ratio, width, height);
      expect(isCropShape(crop)).toBe(true);
      expect((crop.width * width) / (crop.height * height)).toBeCloseTo(ratio, CLOSE);
      expect(Math.max(crop.width, crop.height)).toBeCloseTo(1, CLOSE);
      expect(crop.x + crop.width / 2).toBeCloseTo(0.5, CLOSE);
      expect(crop.y + crop.height / 2).toBeCloseTo(0.5, CLOSE);
    });
  });

  it("gives the minimum precedence over a ratio the frame is too elongated to hold", () => {
    const crop = fitAspect(16 / 9, 100, 5000);
    expect(crop.height).toBe(MIN_CROP_FRACTION);
    expect(isCropShape(crop)).toBe(true);
  });

  it("locks nothing for a free crop, and the frame's own shape for the original", () => {
    expect(aspectRatio("free", 3000, 2000)).toBeNull();
    expect(aspectRatio("original", 3000, 2000)).toBe(1.5);
    expect(isFullFrame(fitAspect(1.5, 3000, 2000))).toBe(true);
  });
});
