import type { CropRect } from "../retouchPhoto/crop.js";
import type { IMAGE_FITS, TEXT_ALIGNS } from "./layers.js";

// Where things go inside a layer's box, in the box's own pixels (its top-left is 0, 0). Pure, so the
// rules are tested without a canvas; render.ts only carries them out.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const WHOLE: CropRect = { x: 0, y: 0, width: 1, height: 1 };
const TO_RADIANS = Math.PI / 180;
/** Line spacing as a multiple of the font size. */
export const LINE_HEIGHT = 1.25;

/** The part of the image drawn (`source`, in image pixels) and where it lands in a `width` x `height` box. */
export function imagePlacement(
  box: { width: number; height: number },
  image: { width: number; height: number },
  fit: (typeof IMAGE_FITS)[number],
  crop: CropRect = WHOLE,
): { source: Rect; target: Rect } {
  const source = { x: crop.x * image.width, y: crop.y * image.height, width: crop.width * image.width, height: crop.height * image.height };
  if (fit === "stretch") return { source, target: { x: 0, y: 0, width: box.width, height: box.height } };
  if (fit === "contain") {
    const scale = Math.min(box.width / source.width, box.height / source.height);
    const width = source.width * scale;
    const height = source.height * scale;
    return { source, target: { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height } };
  }
  // Cover: the middle of the source with the box's proportions, filling the box.
  const scale = Math.max(box.width / source.width, box.height / source.height);
  const width = box.width / scale;
  const height = box.height / scale;
  return {
    source: { x: source.x + (source.width - width) / 2, y: source.y + (source.height - height) / 2, width, height },
    target: { x: 0, y: 0, width: box.width, height: box.height },
  };
}

/** `line` split before its last space, or before its last character when it has none (CJK, a long word). */
function splitOverflow(line: string): { head: string; tail: string } {
  const space = line.lastIndexOf(" ");
  if (space > 0) return { head: line.slice(0, space).trimEnd(), tail: line.slice(space + 1) };
  const characters = Array.from(line);
  return { head: characters.slice(0, -1).join(""), tail: characters.at(-1) ?? "" };
}

function wrapParagraph(paragraph: string, maxWidth: number, measure: (text: string) => number): string[] {
  const { lines, current } = Array.from(paragraph).reduce<{ lines: string[]; current: string }>(
    (state, character) => {
      const grown = state.current + character;
      if (measure(grown) <= maxWidth || Array.from(grown).length < 2) return { lines: state.lines, current: grown };
      const { head, tail } = splitOverflow(grown);
      return { lines: [...state.lines, head], current: tail };
    },
    { lines: [], current: "" },
  );
  return [...lines, current];
}

/** The text in lines no wider than `maxWidth` where it can be broken: at a space, else between characters. */
export function wrapText(text: string, maxWidth: number, measure: (text: string) => number): string[] {
  return text.split("\n").flatMap((paragraph) => wrapParagraph(paragraph, maxWidth, measure));
}

/** Where a line of text is anchored across the box for its alignment. */
export function textAnchorX(align: (typeof TEXT_ALIGNS)[number], boxWidth: number): number {
  if (align === "center") return boxWidth / 2;
  return align === "right" ? boxWidth : 0;
}

/** A linear gradient's ends: through the box's centre at `angle` degrees clockwise from left-to-right, reaching its corners. */
export function linearGradientEnds(box: { width: number; height: number }, angle: number): { x0: number; y0: number; x1: number; y1: number } {
  const dx = Math.cos(angle * TO_RADIANS);
  const dy = Math.sin(angle * TO_RADIANS);
  const half = Math.abs((box.width / 2) * dx) + Math.abs((box.height / 2) * dy);
  const centreX = box.width / 2;
  const centreY = box.height / 2;
  return { x0: centreX - dx * half, y0: centreY - dy * half, x1: centreX + dx * half, y1: centreY + dy * half };
}

/** A radial gradient's circle: from the box's centre to its farthest corner. */
export const radialGradientRadius = (box: { width: number; height: number }): number => Math.hypot(box.width / 2, box.height / 2);
