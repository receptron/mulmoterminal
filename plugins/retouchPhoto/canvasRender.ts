import { requestFileGrant } from "../../src/composables/grantedTab";
import type { Adjustments } from "./adjustments";
import { coverScale, toRadians, type Geometry } from "./geometry";
import { applyAdjustments } from "./pixels";

// Sliders re-run the transform on every input, so the preview is kept small enough to stay live.
const PREVIEW_MAX_EDGE_PX = 1600;
const JPEG_QUALITY = 0.92;
const REVOKE_DELAY_MS = 1000;

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("this browser gave no 2D canvas context");
  return context;
}

/** The photo, through a one-file grant, so a path outside every served directory still loads. */
export async function loadGrantedImage(absPath: string): Promise<HTMLImageElement> {
  const grant = await requestFileGrant(absPath);
  if (!grant.ok) throw new Error(`file grant ${grant.reason} for ${absPath}`);
  const image = new Image();
  image.src = grant.url;
  try {
    await image.decode();
  } catch (error) {
    throw new Error(`could not decode ${absPath}`, { cause: error });
  }
  return image;
}

function pixelsAt(image: HTMLImageElement, width: number, height: number): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = context2d(canvas);
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}

export function previewPixels(image: HTMLImageElement): ImageData {
  const scale = Math.min(1, PREVIEW_MAX_EDGE_PX / Math.max(image.naturalWidth, image.naturalHeight));
  return pixelsAt(image, Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale));
}

function canvasHolding(pixels: ImageData): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  context2d(canvas).putImageData(pixels, 0, 0);
  return canvas;
}

/** `pixels` drawn onto `target` at the same size, turned about the centre and enlarged to cover the frame. */
function drawStraightened(target: HTMLCanvasElement, pixels: ImageData, degrees: number): void {
  const { width, height } = pixels;
  target.width = width;
  target.height = height;
  const context = context2d(target);
  if (degrees === 0) {
    context.putImageData(pixels, 0, 0);
    return;
  }
  const scale = coverScale(width, height, degrees);
  context.imageSmoothingQuality = "high";
  context.translate(width / 2, height / 2);
  context.rotate(toRadians(degrees));
  context.scale(scale, scale);
  context.drawImage(canvasHolding(pixels), -width / 2, -height / 2);
}

function edited(original: ImageData, adjustments: Adjustments): ImageData {
  const frame = new ImageData(new Uint8ClampedArray(original.data), original.width, original.height);
  applyAdjustments(frame.data, adjustments);
  return frame;
}

/** Paints `original` onto `canvas`, edited unless the user is looking at the original. */
export function paintPreview(canvas: HTMLCanvasElement, original: ImageData, adjustments: Adjustments, geometry: Geometry, showOriginal: boolean): void {
  if (showOriginal) drawStraightened(canvas, original, 0);
  else drawStraightened(canvas, edited(original, adjustments), geometry.straighten);
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("the canvas produced no JPEG"))), "image/jpeg", JPEG_QUALITY);
  });
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Revoking in the same task can cancel the download before WebKit has started reading the blob.
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

/** The same edit on the full-resolution pixels, handed to the browser as a download. */
export async function saveFullResolution(image: HTMLImageElement, adjustments: Adjustments, geometry: Geometry, fileName: string): Promise<void> {
  const full = pixelsAt(image, image.naturalWidth, image.naturalHeight);
  applyAdjustments(full.data, adjustments);
  const canvas = document.createElement("canvas");
  drawStraightened(canvas, full, geometry.straighten);
  download(await canvasToJpeg(canvas), fileName);
}
