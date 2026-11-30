import { requestFileGrant } from "../../src/composables/grantedTab.js";
import type { Adjustments } from "./adjustments.js";
import { cropPixels } from "./crop.js";
import { correctPerspective, hasPerspective, turnPixels } from "./perspective.js";
import { coverScale, isUntransformed, NEUTRAL_GEOMETRY, orientedSize, toRadians, type Geometry } from "./geometry.js";
import { applyAdjustments } from "./pixels.js";
import { applyEffects, hasEffects } from "./effects.js";
import { applyDetail, hasDetail } from "./detail.js";
import { applyTiltShift, hasTiltShift } from "./tiltShift.js";
import { applyMasks, hasMasks, maskCoverage, type Mask } from "./masks.js";
import { filterCurves, filteredAdjustments, type Filter } from "./filters.js";

// Sliders re-run the transform on every input, so the preview is kept small enough to stay live.
const PREVIEW_MAX_EDGE_PX = 1600;
const THUMBNAIL_MAX_EDGE_PX = 96;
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

/** The photo small enough to draw once per filter in the filter row. */
export function thumbnailPixels(image: HTMLImageElement): ImageData {
  const scale = Math.min(1, THUMBNAIL_MAX_EDGE_PX / Math.max(image.naturalWidth, image.naturalHeight));
  return pixelsAt(image, Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)));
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

const MIRRORED = -1;

/** The canvas's part of `Geometry`'s order about the centre of a `width` x `height` frame: rotate, straighten, then flip.
 *  A perspective, which sits between rotate and straighten, is applied to the pixels before this, with the turn then 0. */
function applyGeometry(context: CanvasRenderingContext2D, geometry: Geometry, width: number, height: number): void {
  const scale = coverScale(width, height, geometry.straighten);
  context.translate(width / 2, height / 2);
  context.scale(geometry.flipHorizontal ? MIRRORED : 1, geometry.flipVertical ? MIRRORED : 1);
  context.rotate(toRadians(geometry.straighten));
  context.scale(scale, scale);
  context.rotate(toRadians(geometry.rotate));
}

/** `pixels` drawn onto `target` with `geometry` applied, cut to its crop; the canvas takes the crop's size. */
/** The 2D canvas has no projective transform, so a perspective correction is a pixel pass: turn the pixels, correct
 *  them, and leave the rest of the geometry (now with no turn) to the canvas. */
function perspectiveCorrected(pixels: ImageData, geometry: Geometry): { pixels: ImageData; geometry: Geometry } {
  const perspective = { vertical: geometry.perspectiveVertical, horizontal: geometry.perspectiveHorizontal };
  if (!hasPerspective(perspective)) return { pixels, geometry };
  const turned = turnPixels(pixels.data, pixels.width, pixels.height, geometry.rotate);
  const corrected = correctPerspective(turned.data, turned.width, turned.height, perspective);
  return { pixels: new ImageData(corrected, turned.width, turned.height), geometry: { ...geometry, rotate: 0 } };
}

function drawGeometry(target: HTMLCanvasElement, original: ImageData, wanted: Geometry): void {
  const { pixels, geometry } = perspectiveCorrected(original, wanted);
  const frame = orientedSize(pixels.width, pixels.height, geometry.rotate);
  const crop = cropPixels(geometry.crop, frame.width, frame.height);
  target.width = crop.width;
  target.height = crop.height;
  const context = context2d(target);
  if (isUntransformed(geometry)) {
    context.putImageData(pixels, 0, 0);
    return;
  }
  context.imageSmoothingQuality = "high";
  context.translate(-crop.x, -crop.y);
  applyGeometry(context, geometry, frame.width, frame.height);
  context.drawImage(canvasHolding(pixels), -pixels.width / 2, -pixels.height / 2);
}

/** The colour side of an edit: the user's adjustments and the filter laid over them. */
export interface Tone {
  adjustments: Adjustments;
  filter: Filter | null;
  masks: readonly Mask[];
}

/** `pixels` with the tone applied IN PLACE. */
function applyTone(pixels: Uint8ClampedArray, tone: Tone): void {
  applyAdjustments(pixels, filteredAdjustments(tone.adjustments, tone.filter), filterCurves(tone.filter));
}

/** Masks, detail, tilt-shift, then vignette and grain, on the finished frame: after the geometry, since each depends on where a pixel
 *  ends up, and grain last so it is neither sharpened nor smoothed. */
function finishEffects(canvas: HTMLCanvasElement, tone: Tone): void {
  const adjustments = filteredAdjustments(tone.adjustments, tone.filter);
  if (!hasMasks(tone.masks) && !hasDetail(adjustments) && !hasTiltShift(adjustments) && !hasEffects(adjustments)) return;
  const context = context2d(canvas);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  applyMasks(frame.data, frame.width, frame.height, tone.masks);
  applyDetail(frame.data, frame.width, frame.height, adjustments);
  applyTiltShift(frame.data, frame.width, frame.height, adjustments);
  applyEffects(frame.data, frame.width, frame.height, adjustments);
  context.putImageData(frame, 0, 0);
}

function edited(original: ImageData, tone: Tone): ImageData {
  const frame = new ImageData(new Uint8ClampedArray(original.data), original.width, original.height);
  applyTone(frame.data, tone);
  return frame;
}

/** Paints `original` onto `canvas`, edited unless the user is looking at the original; the card passes the
 *  whole frame as the crop while the crop is being edited. */
export function paintPreview(canvas: HTMLCanvasElement, original: ImageData, tone: Tone, geometry: Geometry, showOriginal: boolean): void {
  if (showOriginal) {
    drawGeometry(canvas, original, NEUTRAL_GEOMETRY);
    return;
  }
  drawGeometry(canvas, edited(original, tone), geometry);
  finishEffects(canvas, tone);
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
export async function saveFullResolution(image: HTMLImageElement, tone: Tone, geometry: Geometry, fileName: string): Promise<void> {
  const full = pixelsAt(image, image.naturalWidth, image.naturalHeight);
  applyTone(full.data, tone);
  const canvas = document.createElement("canvas");
  drawGeometry(canvas, full, geometry);
  finishEffects(canvas, tone);
  download(await canvasToJpeg(canvas), fileName);
}

// The overlay's tint where a mask reaches fully: a translucent red, as is usual for showing a mask.
const OVERLAY_RED = [255, 40, 40] as const;
const OVERLAY_MAX_ALPHA = 140;

/** Paints where the masks reach onto `canvas`, sized `width` x `height` to sit over the preview. */
export function paintMaskOverlay(canvas: HTMLCanvasElement, width: number, height: number, masks: readonly Mask[]): void {
  canvas.width = width;
  canvas.height = height;
  const coverage = maskCoverage(width, height, masks);
  const pixels = new Uint8ClampedArray(width * height * 4);
  coverage.forEach((weight, pixel) => pixels.set([...OVERLAY_RED, weight * OVERLAY_MAX_ALPHA], pixel * 4));
  context2d(canvas).putImageData(new ImageData(pixels, width, height), 0, 0);
}
