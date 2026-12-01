import { loadGrantedImage } from "../retouchPhoto/canvasRender.js";
import { download } from "../retouchPhoto/download.js";
import type { Composition } from "./composition.js";
import { NEUTRAL_ADJUSTMENTS, type Adjustments } from "../retouchPhoto/adjustments.js";
import { applyAdjustments } from "../retouchPhoto/pixels.js";
import { renderComposition, type ImageSource, type LoadedImage } from "./render.js";
import { imageSource, type Toner } from "./tone.js";

// The browser side: photos in through the one-file grant, the document out as a PNG or JPEG.

/** The largest canvas area every browser here draws (WebKit's limit); a bigger export would come out blank. */
export const MAX_EXPORT_PIXELS = 16_777_216;
const JPEG_QUALITY = 0.92;
const WHITE = "#ffffff";

export type ExportFormat = "png" | "jpeg";

export interface LoadedImages {
  images: Map<string, LoadedImage>;
  /** Paths that could not be loaded: their layers are left out of the picture. */
  failed: string[];
}

/** Every photo the document names, each once; one that fails does not stop the others. */
export async function loadLayerImages(composition: Composition): Promise<LoadedImages> {
  const paths = [...new Set(composition.layers.flatMap((layer) => (layer.kind === "image" ? [layer.path] : [])))];
  const settled = await Promise.allSettled(paths.map((path) => loadGrantedImage(path)));
  const images = new Map<string, LoadedImage>();
  const failed: string[] = [];
  settled.forEach((outcome, index) => {
    const path = paths[index] ?? "";
    if (outcome.status === "fulfilled") images.set(path, { source: outcome.value, width: outcome.value.naturalWidth, height: outcome.value.naturalHeight });
    else {
      console.error("[composeLayers]", outcome.reason);
      failed.push(path);
    }
  });
  return { images, failed };
}

export const fitsExport = (composition: Composition, scale: number): boolean => composition.width * scale * (composition.height * scale) <= MAX_EXPORT_PIXELS;

function context2d(canvas: HTMLCanvasElement, readBack = false): CanvasRenderingContext2D {
  const context = canvas.getContext("2d", { willReadFrequently: readBack });
  if (!context) throw new Error("this browser gave no 2D canvas context");
  return context;
}

/** A toner that draws the photo at most `maxEdgePx` on its long side (null for its own size) and applies
 *  retouchPhoto's light and colour adjustments to that copy. */
export function canvasToner(maxEdgePx: number | null): Toner {
  return (image, adjustments: Partial<Adjustments>) => {
    const scale = maxEdgePx === null ? 1 : Math.min(1, maxEdgePx / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = context2d(canvas, true);
    context.drawImage(image.source, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    applyAdjustments(pixels.data, { ...NEUTRAL_ADJUSTMENTS, ...adjustments });
    context.putImageData(pixels, 0, 0);
    return { source: canvas, width: canvas.width, height: canvas.height };
  };
}

/** Where the export's image layers come from: the full photos, toned at their own size. */
export const exportSource = (images: ReadonlyMap<string, LoadedImage>): ImageSource => imageSource(images, canvasToner(null));

/** Draws the document on `canvas`, sizing it to the document at `scale`. */
export function paintComposition(
  canvas: HTMLCanvasElement,
  composition: Composition,
  imageFor: ImageSource,
  scale: number,
  background: string | null = composition.background,
): void {
  canvas.width = Math.max(1, Math.round(composition.width * scale));
  canvas.height = Math.max(1, Math.round(composition.height * scale));
  renderComposition(context2d(canvas), composition, imageFor, scale, background);
}

function canvasToBlob(canvas: HTMLCanvasElement, format: ExportFormat): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(`the canvas produced no ${format}`))), `image/${format}`, JPEG_QUALITY);
  });
}

/** The background an export is drawn on: a JPEG has no transparency, so a transparent document is put on white. */
export const exportBackground = (composition: Composition, format: ExportFormat): string | null =>
  format === "jpeg" ? (composition.background ?? WHITE) : composition.background;

/** The document at `scale`, downloaded as `fileName`. */
export async function exportComposition(
  composition: Composition,
  images: ReadonlyMap<string, LoadedImage>,
  scale: number,
  format: ExportFormat,
  fileName: string,
): Promise<void> {
  const canvas = document.createElement("canvas");
  paintComposition(canvas, composition, exportSource(images), scale, exportBackground(composition, format));
  download(await canvasToBlob(canvas, format), fileName);
}

const UNSAFE_FILE_CHARACTERS = /[\\/:*?"<>|\p{Cc}]+/gu;
const isBlank = (character: string): boolean => character.trim() === "";
// A name starting with a dot is hidden on macOS and Linux; dashes left at either end are what the replacement made.
const isLooseStart = (character: string): boolean => character === "." || character === "-" || isBlank(character);
const isLooseEnd = (character: string): boolean => character === "-" || isBlank(character);

function trimLooseEnds(text: string): string {
  const characters = Array.from(text);
  const first = characters.findIndex((character) => !isLooseStart(character));
  const fromEnd = [...characters].reverse().findIndex((character) => !isLooseEnd(character));
  return first === -1 || fromEnd === -1 ? "" : characters.slice(first, characters.length - fromEnd).join("");
}

/** The download name: the document's title, or "composition", with "@2x" for a double-size export. */
export function exportFileName(composition: Composition, scale: number, format: ExportFormat): string {
  const name = trimLooseEnds((composition.title ?? "").replace(UNSAFE_FILE_CHARACTERS, "-")) || "composition";
  const size = scale === 1 ? "" : `@${scale}x`;
  const extension = format === "jpeg" ? "jpg" : "png";
  return `${name}${size}.${extension}`;
}
