import { describe, it, expect } from "vitest";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";
import { allObjects, isDrawing, readDrawing } from "../../../plugins/drawVector/drawing";
import { OBJECT_KINDS } from "../../../plugins/drawVector/objects";

const SAMPLES = 300;

function anyValue(random: SeededRandom, sensible: unknown): unknown {
  return random.pick([sensible, undefined, null, "x", -1e7, 1e7, Number.NaN, 0.5, 3, true, [], {}, " #ABC ", "#12345678"]);
}

function generatedObject(random: SeededRandom, depth: number): unknown {
  const fields = [
    "name",
    "x",
    "y",
    "rotation",
    "scaleX",
    "scaleY",
    "opacity",
    "visible",
    "locked",
    "fill",
    "stroke",
    "width",
    "height",
    "radius",
    "rx",
    "ry",
    "x1",
    "y1",
    "x2",
    "y2",
    "sides",
    "inner",
    "text",
    "font",
    "size",
    "weight",
    "align",
    "closed",
  ];
  const object: Record<string, unknown> = { kind: random.pick([...OBJECT_KINDS, "video"]) };
  fields.forEach((field) => {
    if (random.below(2) === 0) object[field] = anyValue(random, random.pick(["star", "#336699", 12, "middle", 0.4, 5]));
  });
  if (random.below(2) === 0)
    object.points = Array.from({ length: random.below(5) }, () => ({
      x: anyValue(random, 3),
      y: random.below(9),
      ...(random.below(2) ? { out: { x: 1, y: anyValue(random, 2) } } : {}),
    }));
  if (random.below(3) === 0)
    object.stroke = { colour: anyValue(random, "#000"), width: anyValue(random, 3), dash: [anyValue(random, 2), 4], cap: random.pick(["round", "nope"]) };
  if (object.kind === "group" && depth < 3) object.children = Array.from({ length: random.below(4) }, () => generatedObject(random, depth + 1));
  return object;
}

const generatedArguments = (seed: number): unknown => {
  const random = seededRandom(seed);
  return {
    title: anyValue(random, ` Logo ${seed} `),
    width: anyValue(random, 1 + random.below(9000)),
    height: anyValue(random, 64),
    background: anyValue(random, "#fff"),
    objects: Array.from({ length: random.below(6) }, () => generatedObject(random, 0)),
  };
};

describe("readDrawing", () => {
  it("gives an empty call a square, transparent, empty drawing", () => {
    expect(readDrawing(undefined)).toEqual({ drawing: { width: 512, height: 512, background: null, objects: [] }, problems: [] });
  });

  it("is settled by one pass: what it writes reads back unchanged, and the stored-card guard accepts it", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => generatedArguments(seed)).forEach((args) => {
      const { drawing } = readDrawing(args);
      expect(readDrawing(drawing)).toEqual({ drawing, problems: [] });
      expect(isDrawing(drawing)).toBe(true);
      const names = allObjects(drawing.objects).map((object) => object.name);
      expect(new Set(names).size).toBe(names.length);
    });
  });

  it("names every object apart across the whole tree, the first keeping its own name", () => {
    const { drawing } = readDrawing({
      objects: [
        { kind: "rect", name: "box" },
        {
          kind: "group",
          name: "box",
          children: [
            { kind: "rect", name: "box" },
            { kind: "rect", name: "box 2" },
          ],
        },
      ],
    });
    expect(allObjects(drawing.objects).map((object) => object.name)).toEqual(["box", "box 2", "box 3", "box 2 2"]);
  });
});

describe("isDrawing", () => {
  const good = readDrawing({ objects: [{ kind: "rect", name: "a" }] }).drawing;

  it.each([
    ["a clamped value", { ...good, width: 99999 }],
    ["a colour in another spelling", { ...good, background: "#FFF" }],
    ["a dropped object", { ...good, objects: [...good.objects, { kind: "video" }] }],
    ["a repeated name", { ...good, objects: [...good.objects, ...good.objects] }],
    ["something else", "logo"],
  ])("refuses %s", (_label, value) => {
    expect(isDrawing(value)).toBe(false);
  });
});
