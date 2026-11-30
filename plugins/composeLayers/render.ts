import type { Composition } from "./composition.js";
import type { FillLayer, Gradient, ImageLayer, Layer, ShapeLayer, TextLayer } from "./layers.js";
import { imagePlacement, LINE_HEIGHT, linearGradientEnds, radialGradientRadius, textAnchorX, wrapText } from "./layout.js";

// One renderer for the card's preview and the export: the document drawn on a 2D context at a
// scale. The context is narrowed to what is used, so a spec can record the calls.

export type Painter = Pick<
  CanvasRenderingContext2D,
  | "save"
  | "restore"
  | "scale"
  | "translate"
  | "rotate"
  | "clearRect"
  | "fillRect"
  | "beginPath"
  | "rect"
  | "roundRect"
  | "ellipse"
  | "moveTo"
  | "lineTo"
  | "fill"
  | "stroke"
  | "fillText"
  | "measureText"
  | "drawImage"
  | "createLinearGradient"
  | "createRadialGradient"
  | "globalAlpha"
  | "fillStyle"
  | "strokeStyle"
  | "lineWidth"
  | "font"
  | "textAlign"
  | "textBaseline"
>;

/** A loaded photo and its natural size, by the path its layers name. */
export interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
}

const PERCENT = 100;
const TO_RADIANS = Math.PI / 180;
const FULL_CIRCLE = Math.PI * 2;

function drawImageLayer(painter: Painter, layer: ImageLayer, images: ReadonlyMap<string, LoadedImage>): void {
  const image = images.get(layer.path);
  if (!image) return;
  const { source, target } = imagePlacement(layer, image, layer.fit, layer.crop);
  painter.drawImage(image.source, source.x, source.y, source.width, source.height, target.x, target.y, target.width, target.height);
}

function drawTextLayer(painter: Painter, layer: TextLayer): void {
  painter.font = `${layer.weight} ${layer.size}px ${layer.font}`;
  painter.fillStyle = layer.colour;
  painter.textAlign = layer.align;
  painter.textBaseline = "top";
  const x = textAnchorX(layer.align, layer.width);
  wrapText(layer.text, layer.width, (text) => painter.measureText(text).width).forEach((line, index) => {
    painter.fillText(line, x, index * layer.size * LINE_HEIGHT);
  });
}

function traceShape(painter: Painter, layer: ShapeLayer): void {
  painter.beginPath();
  if (layer.shape === "ellipse") painter.ellipse(layer.width / 2, layer.height / 2, layer.width / 2, layer.height / 2, 0, 0, FULL_CIRCLE);
  else if (layer.shape === "line") {
    painter.moveTo(0, layer.height / 2);
    painter.lineTo(layer.width, layer.height / 2);
  } else if (layer.cornerRadius > 0) painter.roundRect(0, 0, layer.width, layer.height, layer.cornerRadius);
  else painter.rect(0, 0, layer.width, layer.height);
}

function drawShapeLayer(painter: Painter, layer: ShapeLayer): void {
  traceShape(painter, layer);
  if (layer.fill !== null) {
    painter.fillStyle = layer.fill;
    painter.fill();
  }
  if (layer.stroke !== null && layer.strokeWidth > 0) {
    painter.strokeStyle = layer.stroke;
    painter.lineWidth = layer.strokeWidth;
    painter.stroke();
  }
}

function makeGradient(painter: Painter, layer: FillLayer, gradient: Gradient): CanvasGradient {
  if (gradient.kind === "radial") {
    return painter.createRadialGradient(layer.width / 2, layer.height / 2, 0, layer.width / 2, layer.height / 2, radialGradientRadius(layer));
  }
  const { x0, y0, x1, y1 } = linearGradientEnds(layer, gradient.angle);
  return painter.createLinearGradient(x0, y0, x1, y1);
}

function fillPaint(painter: Painter, layer: FillLayer): string | CanvasGradient {
  const { gradient } = layer;
  if (!gradient) return layer.colour;
  const made = makeGradient(painter, layer, gradient);
  made.addColorStop(0, gradient.from);
  made.addColorStop(1, gradient.to);
  return made;
}

function drawFillLayer(painter: Painter, layer: FillLayer): void {
  painter.fillStyle = fillPaint(painter, layer);
  painter.fillRect(0, 0, layer.width, layer.height);
}

function drawLayer(painter: Painter, layer: Layer, images: ReadonlyMap<string, LoadedImage>): void {
  if (layer.kind === "image") drawImageLayer(painter, layer, images);
  else if (layer.kind === "text") drawTextLayer(painter, layer);
  else if (layer.kind === "shape") drawShapeLayer(painter, layer);
  else drawFillLayer(painter, layer);
}

/** The layer in its box: moved to it, turned about its centre, at its opacity. */
function placeLayer(painter: Painter, layer: Layer, images: ReadonlyMap<string, LoadedImage>): void {
  painter.save();
  painter.globalAlpha = layer.opacity / PERCENT;
  painter.translate(layer.x + layer.width / 2, layer.y + layer.height / 2);
  painter.rotate(layer.rotation * TO_RADIANS);
  painter.translate(-layer.width / 2, -layer.height / 2);
  drawLayer(painter, layer, images);
  painter.restore();
}

/** The document at `scale` (1 is its own pixels) on a canvas already that size; `background` overrides the document's. */
export function renderComposition(
  painter: Painter,
  composition: Composition,
  images: ReadonlyMap<string, LoadedImage>,
  scale: number,
  background: string | null = composition.background,
): void {
  painter.save();
  painter.scale(scale, scale);
  painter.clearRect(0, 0, composition.width, composition.height);
  if (background !== null) {
    painter.fillStyle = background;
    painter.fillRect(0, 0, composition.width, composition.height);
  }
  composition.layers.filter((layer) => layer.visible && layer.opacity > 0).forEach((layer) => placeLayer(painter, layer, images));
  painter.restore();
}
