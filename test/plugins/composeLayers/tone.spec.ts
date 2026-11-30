import { describe, it, expect, vi } from "vitest";
import { readComposition } from "../../../plugins/composeLayers/composition";
import type { ImageLayer } from "../../../plugins/composeLayers/layers";
import { BLEND_MODES } from "../../../plugins/composeLayers/layers";
import type { LoadedImage } from "../../../plugins/composeLayers/render";
import { compositeOperation, imageSource, TONED_CACHE_SIZE } from "../../../plugins/composeLayers/tone";

const photo: LoadedImage = { source: document.createElement("img"), width: 40, height: 20 };
const images = new Map([["/p/a.jpg", photo]]);

function imageLayer(fields: Record<string, unknown> = {}): ImageLayer {
  const [layer] = readComposition({ layers: [{ kind: "image", path: "/p/a.jpg", ...fields }] }).composition.layers;
  if (layer?.kind !== "image") throw new Error("no image layer");
  return layer;
}

describe("compositeOperation", () => {
  it("is plain painting for normal or no mode, and the mode's own name otherwise", () => {
    expect(compositeOperation(undefined)).toBe("source-over");
    expect(compositeOperation("normal")).toBe("source-over");
    BLEND_MODES.filter((mode) => mode !== "normal").forEach((mode) => expect(compositeOperation(mode)).toBe(mode));
  });
});

describe("imageSource", () => {
  it("draws a layer without adjustments from the photo as loaded, and one whose photo is missing from nothing", () => {
    const tone = vi.fn();
    const source = imageSource(images, tone);
    expect(source(imageLayer())).toBe(photo);
    expect(source(imageLayer({ path: "/p/missing.jpg", adjustments: { exposure: 1 } }))).toBeUndefined();
    expect(tone).not.toHaveBeenCalled();
  });

  it("tones a photo once per set of adjustments, however often the layer is drawn", () => {
    const toned: LoadedImage = { ...photo, width: 4 };
    const tone = vi.fn(() => toned);
    const source = imageSource(images, tone);
    const layer = imageLayer({ adjustments: { exposure: 1 } });
    expect(source(layer)).toBe(toned);
    expect(source({ ...layer, x: 300 })).toBe(toned);
    expect(tone).toHaveBeenCalledTimes(1);
    expect(tone).toHaveBeenCalledWith(photo, { exposure: 1 });
    source(imageLayer({ adjustments: { exposure: 2 } }));
    expect(tone).toHaveBeenCalledTimes(2);
  });

  it("keeps only the most recent copies, so a slider dragged through many values does not keep them all", () => {
    const tone = vi.fn((image: LoadedImage) => ({ ...image }));
    const source = imageSource(images, tone);
    Array.from({ length: TONED_CACHE_SIZE + 1 }, (_unused, step) => source(imageLayer({ adjustments: { contrast: step + 1 } })));
    // The newest is still kept; the oldest was let go and is made again.
    source(imageLayer({ adjustments: { contrast: TONED_CACHE_SIZE + 1 } }));
    expect(tone).toHaveBeenCalledTimes(TONED_CACHE_SIZE + 1);
    source(imageLayer({ adjustments: { contrast: 1 } }));
    expect(tone).toHaveBeenCalledTimes(TONED_CACHE_SIZE + 2);
  });

  it("tones again when a photo is loaded anew under the same path", () => {
    const tone = vi.fn((image: LoadedImage) => ({ ...image }));
    const loaded = new Map(images);
    const source = imageSource(loaded, tone);
    const layer = imageLayer({ adjustments: { exposure: 1 } });
    source(layer);
    loaded.set("/p/a.jpg", { ...photo, width: 80 });
    expect(source(layer)?.width).toBe(80);
    expect(tone).toHaveBeenCalledTimes(2);
  });
});
