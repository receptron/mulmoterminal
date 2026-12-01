import { describe, it, expect } from "vitest";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import { exportFileName, MAX_EXPORT_PIXELS, MAX_EXPORT_WIDTH_PX, pngSize, svgDataUrl } from "../../../plugins/drawVector/vectorExport";

const drawing = (args: Record<string, unknown>) => readDrawing(args).drawing;

describe("pngSize", () => {
  it("follows the view box's proportions at the width asked for", () => {
    expect(pngSize(drawing({ width: 200, height: 100 }), 1000)).toEqual({ width: 1000, height: 500 });
    expect(pngSize(drawing({ width: 200, height: 100 }), Number.NaN)).toEqual({ width: 200, height: 100 });
    expect(pngSize(drawing({ width: 200, height: 100 }), 0)).toEqual({ width: 1, height: 1 });
  });

  it("stays within the widest and the largest canvas a browser draws", () => {
    expect(pngSize(drawing({ width: 1000, height: 10 }), 99_999).width).toBe(MAX_EXPORT_WIDTH_PX);
    const tall = pngSize(drawing({ width: 100, height: 8000 }), MAX_EXPORT_WIDTH_PX);
    expect(tall.width * tall.height).toBeLessThanOrEqual(MAX_EXPORT_PIXELS);
  });
});

describe("exportFileName and svgDataUrl", () => {
  it("names the file after the title, safely, with the width for a PNG", () => {
    expect(exportFileName(drawing({ title: "Logo" }), "svg")).toBe("Logo.svg");
    expect(exportFileName(drawing({ title: "../a:b" }), "png", 512)).toBe("a-b-512px.png");
    expect(exportFileName(drawing({}), "svg")).toBe("drawing.svg");
  });

  it("carries the SVG as an encoded image URL", () => {
    expect(svgDataUrl('<svg a="#"/>')).toBe("data:image/svg+xml;charset=utf-8,%3Csvg%20a%3D%22%23%22%2F%3E");
  });
});
