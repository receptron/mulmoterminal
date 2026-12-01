import type { Painter } from "../../../plugins/composeLayers/render";

// A 2D context that keeps what was asked of it: each call, with the colour and opacity in force
// for the ones that put paint down.

export type Call = { name: string; args: unknown[]; alpha?: number; style?: unknown; blend?: GlobalCompositeOperation };

const metrics = (width: number): TextMetrics => ({
  width,
  actualBoundingBoxAscent: 0,
  actualBoundingBoxDescent: 0,
  actualBoundingBoxLeft: 0,
  actualBoundingBoxRight: width,
  alphabeticBaseline: 0,
  emHeightAscent: 0,
  emHeightDescent: 0,
  fontBoundingBoxAscent: 0,
  fontBoundingBoxDescent: 0,
  hangingBaseline: 0,
  ideographicBaseline: 0,
});

export const CHARACTER_WIDTH_PX = 10;

type PainterState = Pick<
  Painter,
  "globalAlpha" | "globalCompositeOperation" | "fillStyle" | "strokeStyle" | "lineWidth" | "font" | "textAlign" | "textBaseline"
>;

export function recordingPainter(): Painter & { calls: Call[]; stops: [number, string][] } {
  const calls: Call[] = [];
  const stops: [number, string][] = [];
  const gradient =
    (name: string) =>
    (...args: unknown[]): CanvasGradient => {
      calls.push({ name, args });
      return { addColorStop: (offset: number, colour: string) => void stops.push([offset, colour]) };
    };
  const painter: PainterState & { calls: Call[]; stops: [number, string][] } = {
    calls,
    stops,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "start",
    textBaseline: "alphabetic",
  };
  const record =
    (name: string) =>
    (...args: unknown[]) =>
      void calls.push({ name, args });
  const paint =
    (name: string, style: () => unknown) =>
    (...args: unknown[]) =>
      void calls.push({
        name,
        args,
        alpha: painter.globalAlpha,
        style: style(),
        ...(painter.globalCompositeOperation === "source-over" ? {} : { blend: painter.globalCompositeOperation }),
      });
  return Object.assign(painter, {
    save: record("save"),
    restore: record("restore"),
    scale: record("scale"),
    translate: record("translate"),
    rotate: record("rotate"),
    clearRect: record("clearRect"),
    beginPath: record("beginPath"),
    rect: record("rect"),
    roundRect: record("roundRect"),
    ellipse: record("ellipse"),
    moveTo: record("moveTo"),
    lineTo: record("lineTo"),
    fillRect: paint("fillRect", () => painter.fillStyle),
    fill: paint("fill", () => painter.fillStyle),
    stroke: paint("stroke", () => [painter.strokeStyle, painter.lineWidth]),
    fillText: paint("fillText", () => [painter.fillStyle, painter.font, painter.textAlign]),
    drawImage: paint("drawImage", () => null),
    measureText: (text: string) => metrics(Array.from(text).length * CHARACTER_WIDTH_PX),
    createLinearGradient: gradient("createLinearGradient"),
    createRadialGradient: gradient("createRadialGradient"),
  });
}
