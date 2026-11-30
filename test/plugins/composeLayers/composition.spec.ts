import { describe, it, expect } from "vitest";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";
import { isComposition, readComposition, uniqueNames, MAX_CANVAS_PX, MAX_LAYERS } from "../../../plugins/composeLayers/composition";
import { LAYER_KINDS, readLayer, type Layer } from "../../../plugins/composeLayers/layers";

const SAMPLES = 300;
const CANVAS = { width: 100, height: 100 };

/** A value of any type, now and then a sensible one: what an agent's arguments look like at their worst. */
function anyValue(random: SeededRandom, sensible: unknown): unknown {
  return random.pick([sensible, undefined, null, "x", -1e7, 1e7, Number.NaN, 0.5, 42, true, [], {}, " #ABC ", "#12345678"]);
}

function generatedLayer(random: SeededRandom): unknown {
  const fields = [
    "name",
    "x",
    "y",
    "width",
    "height",
    "rotation",
    "opacity",
    "visible",
    "text",
    "font",
    "size",
    "weight",
    "align",
    "colour",
    "shape",
    "fill",
    "stroke",
    "strokeWidth",
    "cornerRadius",
    "fit",
  ];
  const layer: Record<string, unknown> = { kind: random.pick([...LAYER_KINDS, "video", undefined]) };
  fields.forEach((field) => {
    if (random.below(2) === 0) layer[field] = anyValue(random, random.pick(["title", "#336699", 12, "center", "ellipse", "serif"]));
  });
  if (random.below(2) === 0) layer.path = random.pick(["/p/a.jpg", "a.jpg", "/p/b.svg", 3]);
  if (random.below(3) === 0) layer.crop = { x: random.fraction(), y: random.fraction(), width: random.fraction(), height: random.fraction() };
  if (random.below(3) === 0)
    layer.gradient = {
      kind: random.pick(["linear", "radial", "conic"]),
      from: anyValue(random, "#000"),
      to: anyValue(random, "#fff"),
      angle: anyValue(random, 30),
    };
  return layer;
}

function generatedArguments(seed: number): unknown {
  const random = seededRandom(seed);
  return {
    title: anyValue(random, ` Poster ${seed} `),
    width: anyValue(random, 1 + random.below(5000)),
    height: anyValue(random, 1 + random.below(5000)),
    background: anyValue(random, "#fafafa"),
    layers: Array.from({ length: random.below(8) }, () => generatedLayer(random)),
  };
}

describe("readComposition", () => {
  it("gives an empty call a square, transparent, empty canvas", () => {
    expect(readComposition(undefined)).toEqual({ composition: { width: 1080, height: 1080, background: null, layers: [] }, problems: [] });
  });

  it("clamps and rounds the canvas, trims the title, and reads the background", () => {
    const { composition } = readComposition({ title: "  Spring sale ", width: 9999, height: 0.4, background: "#FFF" });
    expect(composition).toEqual({ title: "Spring sale", width: MAX_CANVAS_PX, height: 1, background: "#ffffff", layers: [] });
  });

  it("says which layers were dropped, by their place in the list, and keeps the rest in order", () => {
    const { composition, problems } = readComposition({ layers: [{ kind: "fill" }, { kind: "video" }, { kind: "image", path: "x.jpg" }, { kind: "text" }] });
    expect(composition.layers.map((layer) => layer.kind)).toEqual(["fill", "text"]);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^layer 2 dropped: unknown kind "video"/);
    expect(problems[1]).toMatch(/^layer 3 dropped: .*absolute/);
  });

  it("keeps at most the limit of layers, and says so", () => {
    const { composition, problems } = readComposition({ layers: Array.from({ length: MAX_LAYERS + 3 }, () => ({ kind: "fill" })) });
    expect(composition.layers).toHaveLength(MAX_LAYERS);
    expect(problems).toEqual([`only the first ${MAX_LAYERS} layers are kept`]);
  });

  it("is settled by one pass: what it writes reads back unchanged, and the stored-card guard accepts it", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => generatedArguments(seed)).forEach((args) => {
      const { composition } = readComposition(args);
      expect(readComposition(composition)).toEqual({ composition, problems: [] });
      expect(isComposition(composition)).toBe(true);
    });
  });
});

describe("isComposition", () => {
  const good = readComposition({ layers: [{ kind: "text", text: "Hi" }] }).composition;

  it.each([
    ["a clamped value", { ...good, width: 99999 }],
    ["a colour in another spelling", { ...good, background: "#FFF" }],
    ["a dropped layer", { ...good, layers: [...good.layers, { kind: "video" }] }],
    ["a repeated name", { ...good, layers: [...good.layers, ...good.layers] }],
    ["something else", "poster"],
  ])("refuses %s", (_label, value) => {
    expect(isComposition(value)).toBe(false);
  });
});

describe("uniqueNames", () => {
  const layer = (name: string): Layer => {
    const read = readLayer({ kind: "fill", name }, CANVAS);
    if (!read.ok) throw new Error(read.problem);
    return read.layer;
  };

  it("numbers repeats from 2, keeps the first, and never lands on a name already given", () => {
    expect(uniqueNames(["logo", "logo", "logo 2", "logo"].map(layer)).map((each) => each.name)).toEqual(["logo", "logo 2", "logo 2 2", "logo 3"]);
  });

  it("stays within the name length when it adds a number", () => {
    const long = "n".repeat(40);
    const names = uniqueNames([long, long].map(layer)).map((each) => each.name);
    expect(names[1]).toHaveLength(40);
    expect(new Set(names).size).toBe(2);
  });
});
