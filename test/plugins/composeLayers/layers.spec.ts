import { describe, it, expect } from "vitest";
import { normalizeRotation, readLayer, MAX_BOX_PX, MAX_TEXT_LENGTH, type Layer } from "../../../plugins/composeLayers/layers";

const CANVAS = { width: 800, height: 600 };

function read(raw: unknown): Layer {
  const outcome = readLayer(raw, CANVAS);
  if (!outcome.ok) throw new Error(outcome.problem);
  return outcome.layer;
}

describe("readLayer", () => {
  it("fills a bare layer's box with the canvas and gives it the defaults", () => {
    expect(read({ kind: "fill" })).toEqual({
      kind: "fill",
      name: "fill",
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      rotation: 0,
      opacity: 100,
      visible: true,
      colour: "#000000",
    });
  });

  it("clamps the box, the opacity and the name, and keeps visible false only when it is false", () => {
    const layer = read({ kind: "fill", name: `  ${"n".repeat(60)} `, x: -1e9, y: 1e9, width: 0, height: 1e9, opacity: 140, visible: 0 });
    expect(layer).toMatchObject({ name: "n".repeat(40), x: -MAX_BOX_PX, y: MAX_BOX_PX, width: 1, height: MAX_BOX_PX, opacity: 100, visible: true });
    expect(read({ kind: "fill", visible: false, opacity: -5 })).toMatchObject({ visible: false, opacity: 0 });
    expect(read({ kind: "fill", x: Number.NaN, width: "wide" })).toMatchObject({ x: 0, width: 800 });
  });

  it("reads an image with an absolute photo path, its fit and a crop, and drops a whole-photo crop", () => {
    expect(read({ kind: "image", path: " /p/a.jpg ", fit: "contain", crop: { x: 0.1, y: 0, width: 0.5, height: 1 } })).toMatchObject({
      kind: "image",
      path: "/p/a.jpg",
      fit: "contain",
      crop: { x: 0.1, y: 0, width: 0.5, height: 1 },
    });
    const whole = read({ kind: "image", path: "/p/a.png", fit: "zoom", crop: { x: 0, y: 0, width: 1, height: 1 } });
    expect(whole).toMatchObject({ fit: "cover" });
    expect(whole).not.toHaveProperty("crop");
  });

  it.each([{ path: "a.jpg" }, { path: "/p/a.svg" }, {}, { path: 3 }, { path: `/${"p".repeat(4096)}.jpg` }])("refuses an image with %j", (fields) => {
    expect(readLayer({ kind: "image", ...fields }, CANVAS).ok).toBe(false);
  });

  it("reads text, rounding the weight to a hundred and cutting a very long text", () => {
    expect(read({ kind: "text", text: "Hi", font: "serif", size: 2000, weight: 651, colour: "#F00", align: "center" })).toMatchObject({
      text: "Hi",
      font: "serif",
      size: 1000,
      weight: 700,
      colour: "#ff0000",
      align: "center",
    });
    expect(read({ kind: "text", text: "x".repeat(MAX_TEXT_LENGTH + 5), font: "cursive", weight: 50, align: "justify" })).toMatchObject({
      font: "sans-serif",
      weight: 100,
      align: "left",
      colour: "#000000",
    });
    const long = read({ kind: "text", text: "x".repeat(MAX_TEXT_LENGTH + 5) });
    expect(long.kind === "text" ? long.text.length : 0).toBe(MAX_TEXT_LENGTH);
    expect(read({ kind: "text" })).toMatchObject({ text: "", size: 48, weight: 400 });
  });

  it("strokes a shape that would otherwise draw nothing, never fills a line, and rounds only a rectangle's corners", () => {
    expect(read({ kind: "shape", shape: "ellipse", fill: "#00f" })).toMatchObject({ fill: "#0000ff", stroke: null, cornerRadius: 0 });
    expect(read({ kind: "shape", shape: "line", fill: "#00f" })).toMatchObject({ fill: null, stroke: "#000000" });
    expect(read({ kind: "shape" })).toMatchObject({ shape: "rectangle", fill: null, stroke: "#000000", strokeWidth: 4 });
    expect(read({ kind: "shape", shape: "rectangle", fill: "#fff", cornerRadius: 12 })).toMatchObject({ cornerRadius: 12 });
    expect(read({ kind: "shape", shape: "ellipse", fill: "#fff", cornerRadius: 12 })).toMatchObject({ cornerRadius: 0 });
  });

  it("reads a gradient fill, keeping its start as the colour, and falls back to the colour for an unreadable one", () => {
    expect(read({ kind: "fill", colour: "#fff", gradient: { from: "#000", to: "#fff", angle: 450 } })).toMatchObject({
      colour: "#000000",
      gradient: { kind: "linear", from: "#000000", to: "#ffffff", angle: 90 },
    });
    expect(read({ kind: "fill", gradient: { kind: "radial", from: "#000", to: "#fff", angle: 45 } })).toMatchObject({ gradient: { kind: "radial", angle: 0 } });
    expect(read({ kind: "fill", colour: "#fff", gradient: { from: "#000" } })).not.toHaveProperty("gradient");
  });

  it("keeps a blend mode other than normal, and writes none for normal or an unknown one", () => {
    expect(read({ kind: "fill", blend: "multiply" })).toMatchObject({ blend: "multiply" });
    expect(read({ kind: "fill", blend: "normal" })).not.toHaveProperty("blend");
    expect(read({ kind: "fill", blend: "plus-lighter" })).not.toHaveProperty("blend");
  });

  it("keeps an image's light and colour adjustments in range, drops the rest, and writes none when nothing is left", () => {
    expect(read({ kind: "image", path: "/p/a.jpg", adjustments: { exposure: 9, contrast: 20, sharpness: 50, nonsense: 3 } })).toMatchObject({
      adjustments: { exposure: 3, contrast: 20 },
    });
    expect(read({ kind: "image", path: "/p/a.jpg", adjustments: { sharpness: 50 } })).not.toHaveProperty("adjustments");
    expect(read({ kind: "fill", adjustments: { exposure: 1 } })).not.toHaveProperty("adjustments");
  });

  it.each([null, 3, [], { kind: "video" }, {}])("refuses %j", (raw) => {
    expect(readLayer(raw, CANVAS).ok).toBe(false);
  });
});

describe("normalizeRotation", () => {
  it.each([
    [0, 0],
    [90, 90],
    [180, 180],
    [-180, 180],
    [270, -90],
    [-270, 90],
    [720.5, 0.5],
    ["x", 0],
    [Number.POSITIVE_INFINITY, 0],
  ])("turns %j into %j", (raw, expected) => {
    expect(normalizeRotation(raw)).toBeCloseTo(expected, 9);
  });
});
