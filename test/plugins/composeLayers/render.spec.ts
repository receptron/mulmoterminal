import { describe, it, expect } from "vitest";
import { readComposition } from "../../../plugins/composeLayers/composition";
import { renderComposition, type LoadedImage } from "../../../plugins/composeLayers/render";
import { CHARACTER_WIDTH_PX, recordingPainter, type Call } from "./recordingPainter";

const photo: LoadedImage = { source: document.createElement("img"), width: 400, height: 200 };
const images = new Map([["/p/a.jpg", photo]]);

function draw(args: unknown, scale = 1, background?: string | null) {
  const painter = recordingPainter();
  const { composition } = readComposition(args);
  const imageFor = (layer: { path: string }) => images.get(layer.path);
  if (background === undefined) renderComposition(painter, composition, imageFor, scale);
  else renderComposition(painter, composition, imageFor, scale, background);
  return painter;
}

const named = (calls: readonly Call[], name: string): Call[] => calls.filter((call) => call.name === name);

describe("renderComposition", () => {
  it("scales the whole document, clears it, and paints its background first", () => {
    const { calls } = draw({ width: 300, height: 200, background: "#123456", layers: [] }, 2);
    expect(calls.slice(0, 4)).toEqual([
      { name: "save", args: [] },
      { name: "scale", args: [2, 2] },
      { name: "clearRect", args: [0, 0, 300, 200] },
      { name: "fillRect", args: [0, 0, 300, 200], alpha: 1, style: "#123456" },
    ]);
    expect(calls.at(-1)).toEqual({ name: "restore", args: [] });
  });

  it("leaves a transparent document clear unless told to put it on a colour", () => {
    expect(named(draw({ layers: [] }).calls, "fillRect")).toEqual([]);
    expect(named(draw({ layers: [] }, 1, "#ffffff").calls, "fillRect")[0]?.style).toBe("#ffffff");
  });

  it("draws layers bottom first, each in its own box turned about its centre at its opacity", () => {
    const { calls } = draw({
      layers: [
        { kind: "fill", name: "back", colour: "#ff0000" },
        { kind: "fill", name: "card", x: 10, y: 20, width: 100, height: 50, rotation: 90, opacity: 40, colour: "#00ff00" },
      ],
    });
    const fills = named(calls, "fillRect");
    expect(fills.map((call) => call.style)).toEqual(["#ff0000", "#00ff00"]);
    expect(fills[1]).toMatchObject({ args: [0, 0, 100, 50], alpha: 0.4 });
    const card = calls.slice(calls.map((call) => call.name).lastIndexOf("save"));
    expect(card.slice(1, 4)).toEqual([
      { name: "translate", args: [60, 45] },
      { name: "rotate", args: [Math.PI / 2] },
      { name: "translate", args: [-50, -25] },
    ]);
  });

  it("skips a hidden or fully transparent layer", () => {
    const { calls } = draw({
      layers: [
        { kind: "fill", visible: false },
        { kind: "fill", opacity: 0 },
      ],
    });
    expect(named(calls, "fillRect")).toEqual([]);
    expect(named(calls, "save")).toHaveLength(1);
  });

  it("draws an image's placement, and leaves out one that did not load", () => {
    const { calls } = draw({
      layers: [
        { kind: "image", path: "/p/a.jpg", width: 100, height: 100 },
        { kind: "image", path: "/p/missing.jpg" },
      ],
    });
    expect(named(calls, "drawImage")).toEqual([{ name: "drawImage", args: [photo.source, 100, 0, 200, 200, 0, 0, 100, 100], alpha: 1, style: null }]);
  });

  it("writes text in wrapped lines, one line height apart, anchored for its alignment", () => {
    const { calls } = draw({
      layers: [{ kind: "text", text: "aa bb", size: 20, weight: 700, font: "serif", colour: "#333", align: "right", width: 3 * CHARACTER_WIDTH_PX }],
    });
    expect(named(calls, "fillText").map((call) => [call.args, call.style])).toEqual([
      [
        ["aa", 30, 0],
        ["#333333", "700 20px serif", "right"],
      ],
      [
        ["bb", 30, 25],
        ["#333333", "700 20px serif", "right"],
      ],
    ]);
  });

  it("traces each shape in its box, filling and stroking as it says", () => {
    const shape = (fields: Record<string, unknown>) => draw({ layers: [{ kind: "shape", width: 80, height: 40, ...fields }] }).calls;
    const ellipse = shape({ shape: "ellipse", fill: "#00f", stroke: "#f00", strokeWidth: 3 });
    expect(named(ellipse, "ellipse")[0]?.args).toEqual([40, 20, 40, 20, 0, 0, Math.PI * 2]);
    expect(named(ellipse, "fill")[0]?.style).toBe("#0000ff");
    expect(named(ellipse, "stroke")[0]?.style).toEqual(["#ff0000", 3]);
    const line = shape({ shape: "line" });
    expect([named(line, "moveTo")[0]?.args, named(line, "lineTo")[0]?.args]).toEqual([
      [0, 20],
      [80, 20],
    ]);
    expect(named(line, "fill")).toEqual([]);
    expect(named(shape({ fill: "#fff", cornerRadius: 6 }), "roundRect")[0]?.args).toEqual([0, 0, 80, 40, 6]);
    expect(named(shape({ fill: "#fff" }), "rect")[0]?.args).toEqual([0, 0, 80, 40]);
    expect(named(shape({ fill: "#fff", strokeWidth: 0, stroke: "#000" }), "stroke")).toEqual([]);
  });

  it("fills with a gradient from its first colour to its second", () => {
    const linear = draw({ layers: [{ kind: "fill", width: 100, height: 50, gradient: { from: "#000", to: "#fff" } }] });
    expect(named(linear.calls, "createLinearGradient")[0]?.args).toEqual([0, 25, 100, 25]);
    expect(linear.stops).toEqual([
      [0, "#000000"],
      [1, "#ffffff"],
    ]);
    const radial = draw({ layers: [{ kind: "fill", width: 60, height: 80, gradient: { kind: "radial", from: "#000", to: "#fff" } }] });
    expect(named(radial.calls, "createRadialGradient")[0]?.args).toEqual([30, 40, 0, 30, 40, 50]);
  });

  it("paints each layer in its blend mode, and the next one plainly again", () => {
    const { calls } = draw({
      layers: [
        { kind: "fill", name: "photo-ish", blend: "multiply" },
        { kind: "fill", name: "plain" },
      ],
    });
    expect(named(calls, "fillRect").map((call) => call.blend)).toEqual(["multiply", undefined]);
  });

  it("draws a photo inside its own box wherever the box is, the box's place given once by the move to it", () => {
    ["stretch", "cover"].forEach((fit) => {
      const { calls } = draw({ layers: [{ kind: "image", path: "/p/a.jpg", x: 300, y: 120, width: 100, height: 50, fit }] });
      expect(named(calls, "translate")[0]?.args).toEqual([350, 145]);
      expect(named(calls, "drawImage")[0]?.args.slice(5)).toEqual([0, 0, 100, 50]);
    });
  });

  it("draws a contained or cropped photo where its placement says, inside the box", () => {
    const contained = draw({ layers: [{ kind: "image", path: "/p/a.jpg", x: 50, y: 50, width: 100, height: 100, fit: "contain" }] });
    expect(named(contained.calls, "drawImage")[0]?.args.slice(1)).toEqual([0, 0, 400, 200, 0, 25, 100, 50]);
    const cropped = draw({
      layers: [{ kind: "image", path: "/p/a.jpg", x: 50, y: 50, width: 100, height: 50, fit: "stretch", crop: { x: 0.5, y: 0, width: 0.5, height: 1 } }],
    });
    expect(named(cropped.calls, "drawImage")[0]?.args.slice(1)).toEqual([200, 0, 200, 200, 0, 0, 100, 50]);
  });

  it("keeps a layer's blend and opacity to that layer, the state put back after it", () => {
    const { calls } = draw({
      layers: [
        { kind: "fill", blend: "screen", opacity: 50 },
        { kind: "fill", name: "after" },
      ],
    });
    const saves = named(calls, "save").length;
    expect(named(calls, "restore")).toHaveLength(saves);
    expect(named(calls, "fillRect").map((call) => [call.alpha, call.blend])).toEqual([
      [0.5, "screen"],
      [1, undefined],
    ]);
  });
});
