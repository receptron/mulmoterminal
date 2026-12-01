import { download } from "../retouchPhoto/download.js";
import type { Drawing } from "./drawing.js";
import { toSvg } from "./svg.js";

// The drawing out of the card: the SVG as it is, or a PNG drawn from that same SVG at a width the user picks.

/** The largest canvas area every browser here draws (WebKit's limit); a bigger PNG would come out blank. */
export const MAX_EXPORT_PIXELS = 16_777_216;
export const MAX_EXPORT_WIDTH_PX = 8192;

/** The SVG as an image URL: the card shows this, so what is on screen is the file. */
export const svgDataUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** The PNG's size for a requested width: the height follows the view box, and the whole stays within the canvas limit. */
export function pngSize(drawing: Drawing, requestedWidth: number): { width: number; height: number } {
  const aspect = drawing.height / drawing.width;
  const wanted = Number.isFinite(requestedWidth) ? Math.max(1, Math.round(requestedWidth)) : Math.round(drawing.width);
  const byArea = Math.floor(Math.sqrt(MAX_EXPORT_PIXELS / aspect));
  const width = Math.max(1, Math.min(wanted, MAX_EXPORT_WIDTH_PX, byArea));
  return { width, height: Math.max(1, Math.round(width * aspect)) };
}

const UNSAFE_FILE_CHARACTERS = /[\\/:*?"<>|\p{Cc}]+/gu;
const isLoose = (character: string): boolean => character === "." || character === "-" || character.trim() === "";

/** The download name from the title (or "drawing"), safe on every file system and never hidden. */
export function exportFileName(drawing: Drawing, extension: "svg" | "png" | "webm", width?: number): string {
  const characters = Array.from((drawing.title ?? "").replace(UNSAFE_FILE_CHARACTERS, "-"));
  const first = characters.findIndex((character) => !isLoose(character));
  const fromEnd = [...characters].reverse().findIndex((character) => !isLoose(character));
  const stem = first === -1 || fromEnd === -1 ? "drawing" : characters.slice(first, characters.length - fromEnd).join("");
  const size = width === undefined ? "" : `-${width}px`;
  return `${stem}${size}.${extension}`;
}

export function saveSvg(drawing: Drawing): void {
  download(new Blob([toSvg(drawing)], { type: "image/svg+xml" }), exportFileName(drawing, "svg"));
}

/** The drawing as a PNG `requestedWidth` wide (held to the limits), drawn by the browser from the SVG. */
export async function savePng(drawing: Drawing, requestedWidth: number): Promise<void> {
  const { width, height } = pngSize(drawing, requestedWidth);
  const image = new Image();
  image.src = svgDataUrl(toSvg(drawing));
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("this browser gave no 2D canvas context");
  context.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("the canvas produced no PNG"))), "image/png"),
  );
  download(blob, exportFileName(drawing, "png", width));
}
