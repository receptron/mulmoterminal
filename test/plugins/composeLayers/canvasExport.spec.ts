import { describe, it, expect, vi, beforeEach } from "vitest";
import { readComposition } from "../../../plugins/composeLayers/composition";

vi.mock("../../../plugins/retouchPhoto/canvasRender", () => ({ loadGrantedImage: vi.fn() }));
const { loadGrantedImage } = await import("../../../plugins/retouchPhoto/canvasRender");
const { exportBackground, exportFileName, fitsExport, loadLayerImages, MAX_EXPORT_PIXELS } = await import("../../../plugins/composeLayers/canvasExport");

const doc = (args: Record<string, unknown>) => readComposition(args).composition;

describe("loadLayerImages", () => {
  beforeEach(() => {
    vi.mocked(loadGrantedImage).mockReset();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  it("loads each photo once, and lists the ones that fail without stopping the rest", async () => {
    const image = document.createElement("img");
    Object.defineProperty(image, "naturalWidth", { value: 30 });
    Object.defineProperty(image, "naturalHeight", { value: 20 });
    vi.mocked(loadGrantedImage).mockImplementation(async (path) => {
      if (path === "/p/bad.jpg") throw new Error("refused");
      return image;
    });
    const loaded = await loadLayerImages(
      doc({ layers: [{ kind: "image", path: "/p/a.jpg" }, { kind: "image", path: "/p/a.jpg" }, { kind: "image", path: "/p/bad.jpg" }, { kind: "text" }] }),
    );
    expect(vi.mocked(loadGrantedImage).mock.calls.map(([path]) => path)).toEqual(["/p/a.jpg", "/p/bad.jpg"]);
    expect([...loaded.images]).toEqual([["/p/a.jpg", { source: image, width: 30, height: 20 }]]);
    expect(loaded.failed).toEqual(["/p/bad.jpg"]);
  });
});

describe("fitsExport", () => {
  it("allows an export up to the browser's canvas area and no further", () => {
    expect(fitsExport(doc({ width: 2048, height: 2048 }), 2)).toBe(true);
    expect(fitsExport(doc({ width: 2049, height: 2048 }), 2)).toBe(false);
    expect(fitsExport(doc({ width: 4096, height: 4096 }), 1)).toBe(4096 * 4096 <= MAX_EXPORT_PIXELS);
  });
});

describe("exportFileName", () => {
  it("names the file after the title, with the size and the format", () => {
    expect(exportFileName(doc({ title: "Spring sale" }), 1, "png")).toBe("Spring sale.png");
    expect(exportFileName(doc({ title: "Spring sale" }), 2, "jpeg")).toBe("Spring sale@2x.jpg");
  });

  it("keeps a path or a control character out of the name, and falls back when nothing is left", () => {
    expect(exportFileName(doc({ title: "../a/b:c\u0007" }), 1, "png")).toBe("a-b-c.png");
    expect(exportFileName(doc({ title: "///" }), 1, "png")).toBe("composition.png");
    expect(exportFileName(doc({}), 1, "png")).toBe("composition.png");
  });
});

describe("exportBackground", () => {
  it("puts a transparent document on white for a JPEG, keeps it clear for a PNG, and keeps a colour for both", () => {
    expect(exportBackground(doc({}), "jpeg")).toBe("#ffffff");
    expect(exportBackground(doc({}), "png")).toBeNull();
    expect(exportBackground(doc({ background: "#123456" }), "jpeg")).toBe("#123456");
    expect(exportBackground(doc({ background: "#123456" }), "png")).toBe("#123456");
  });
});
