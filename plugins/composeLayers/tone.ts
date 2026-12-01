import type { Adjustments } from "../retouchPhoto/adjustments.js";
import type { BlendMode, ImageLayer } from "./layers.js";
import type { LoadedImage } from "./render.js";

// Blend modes and toned photos, the decisions without the canvas: which 2D operation a blend mode is,
// and which toned copy of a photo a layer is drawn from.

/** The canvas operation for a layer's blend mode: `normal` is plain painting over. */
export const compositeOperation = (blend: BlendMode | undefined): GlobalCompositeOperation =>
  blend === undefined || blend === "normal" ? "source-over" : blend;

/** How many toned copies are kept: enough for the layers of a document, few enough that dragging a slider through
 *  many values does not keep every one of them. */
export const TONED_CACHE_SIZE = 8;

/** A photo with adjustments applied: the pixel work, given to the source so it can be tested without a canvas. */
export type Toner = (image: LoadedImage, adjustments: Partial<Adjustments>) => LoadedImage;

/** What an image layer is drawn from: its photo as loaded, or a toned copy of it, cached by the photo and the
 *  adjustments so that moving or resizing a layer does not redo its pixels. A copy remembers the photo it was made
 *  from, so a photo loaded again under the same path is toned again rather than served stale. */
export function imageSource(images: ReadonlyMap<string, LoadedImage>, tone: Toner): (layer: ImageLayer) => LoadedImage | undefined {
  const toned = new Map<string, { from: LoadedImage; copy: LoadedImage }>();
  return (layer) => {
    const image = images.get(layer.path);
    if (!image || !layer.adjustments) return image;
    const key = JSON.stringify([layer.path, layer.adjustments]);
    const cached = toned.get(key);
    if (cached?.from === image) return cached.copy;
    const made = tone(image, layer.adjustments);
    toned.delete(key);
    toned.set(key, { from: image, copy: made });
    // A Map keeps insertion order, so the first key is the copy made longest ago.
    if (toned.size > TONED_CACHE_SIZE) toned.delete(toned.keys().next().value ?? key);
    return made;
  };
}
