import { describe, it, expect } from "vitest";
import { seededRandom } from "../../helpers/seededRandom";
import { imagePlacement, linearGradientEnds, radialGradientRadius, textAnchorX, wrapText } from "../../../plugins/composeLayers/layout";

const CLOSE = 9;
const SAMPLES = 200;
const charWidth = 10;
const measure = (text: string): number => Array.from(text).length * charWidth;

describe("imagePlacement", () => {
  const photo = { width: 400, height: 200 };

  it("stretches the whole photo over the box", () => {
    expect(imagePlacement({ width: 100, height: 100 }, photo, "stretch")).toEqual({
      source: { x: 0, y: 0, width: 400, height: 200 },
      target: { x: 0, y: 0, width: 100, height: 100 },
    });
  });

  it("fits the whole photo inside the box, centred", () => {
    expect(imagePlacement({ width: 100, height: 100 }, photo, "contain").target).toEqual({ x: 0, y: 25, width: 100, height: 50 });
  });

  it("fills the box with the photo's middle, cut to the box's proportions", () => {
    expect(imagePlacement({ width: 100, height: 100 }, photo, "cover")).toEqual({
      source: { x: 100, y: 0, width: 200, height: 200 },
      target: { x: 0, y: 0, width: 100, height: 100 },
    });
  });

  it("works inside the crop", () => {
    const crop = { x: 0.5, y: 0, width: 0.5, height: 1 };
    expect(imagePlacement({ width: 100, height: 50 }, photo, "cover", crop).source).toEqual({ x: 200, y: 50, width: 200, height: 100 });
  });

  it("keeps the source inside the crop and in the box's proportions when covering, for any box and crop", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed)).forEach((random) => {
      const box = { width: 1 + random.below(1000), height: 1 + random.below(1000) };
      const crop = { x: random.fraction() / 2, y: random.fraction() / 2, width: 0.05 + random.fraction() / 2.2, height: 0.05 + random.fraction() / 2.2 };
      const { source } = imagePlacement(box, photo, "cover", crop);
      expect(source.x).toBeGreaterThanOrEqual(crop.x * photo.width - 1e-9);
      expect(source.x + source.width).toBeLessThanOrEqual((crop.x + crop.width) * photo.width + 1e-9);
      expect(source.y + source.height).toBeLessThanOrEqual((crop.y + crop.height) * photo.height + 1e-9);
      expect(source.width / source.height).toBeCloseTo(box.width / box.height, 6);
    });
  });
});

describe("wrapText", () => {
  it("breaks at the last space that fits, and keeps a hard break", () => {
    expect(wrapText("the quick brown fox", 100, measure)).toEqual(["the quick", "brown fox"]);
    expect(wrapText("one\ntwo", 1000, measure)).toEqual(["one", "two"]);
    expect(wrapText("", 100, measure)).toEqual([""]);
  });

  it("breaks between characters where there is no space, as in Japanese or a long word", () => {
    expect(wrapText("あいうえおかきく", 50, measure)).toEqual(["あいうえお", "かきく"]);
    expect(wrapText("abcdefghij kl", 40, measure)).toEqual(["abcd", "efgh", "ij", "kl"]);
  });

  it("puts at least one character on a line narrower than a character", () => {
    expect(wrapText("abc", 1, measure)).toEqual(["a", "b", "c"]);
  });

  it("keeps every character but the spaces it breaks at, and no line is wider than the box unless it is one character", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seededRandom(seed)).forEach((random) => {
      const text = Array.from({ length: random.below(60) }, () => random.pick(["a", "b", " ", "あ", "\n"])).join("");
      const width = 1 + random.below(120);
      const lines = wrapText(text, width, measure);
      lines.forEach((line) => expect(measure(line) <= width || Array.from(line).length === 1).toBe(true));
      expect(lines.join("").replace(/ /g, "")).toBe(text.replace(/[ \n]/g, ""));
    });
  });
});

describe("textAnchorX", () => {
  it.each([
    ["left", 0],
    ["center", 50],
    ["right", 100],
  ] as const)("anchors %s text at %i", (align, x) => {
    expect(textAnchorX(align, 100)).toBe(x);
  });
});

describe("gradients", () => {
  it("runs a linear gradient through the centre to the box's edges, along its angle", () => {
    const across = linearGradientEnds({ width: 200, height: 100 }, 0);
    expect([across.x0, across.y0, across.x1, across.y1]).toEqual([0, 50, 200, 50]);
    const down = linearGradientEnds({ width: 200, height: 100 }, 90);
    expect(down.x0).toBeCloseTo(100, CLOSE);
    expect(down.y0).toBeCloseTo(0, CLOSE);
    expect(down.y1).toBeCloseTo(100, CLOSE);
  });

  it("reaches both corners on a diagonal", () => {
    const diagonal = linearGradientEnds({ width: 100, height: 100 }, 45);
    // The corners project onto the line at its ends: the ends are as far apart as the corners along it.
    expect(Math.hypot(diagonal.x1 - diagonal.x0, diagonal.y1 - diagonal.y0)).toBeCloseTo(100 * Math.SQRT2, CLOSE);
  });

  it("reaches the farthest corner with a radial gradient", () => {
    expect(radialGradientRadius({ width: 60, height: 80 })).toBe(50);
  });
});
