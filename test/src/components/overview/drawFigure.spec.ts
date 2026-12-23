// jsdom lays nothing out, so Mermaid itself is a stand-in here: what it is told, and what is made of its drawing (#4229).
import { beforeEach, describe, expect, it, vi } from "vitest";

const mermaid = vi.hoisted(() => ({ initialize: vi.fn(), parse: vi.fn(), render: vi.fn() }));
vi.mock("mermaid", () => ({ createMermaid: () => mermaid }));
const { drawFigure, svgSize } = await import("../../../../src/components/overview/drawFigure");

const SVG = '<svg width="100%" viewBox="-8 -8 120.4 60"><text>a # & é</text></svg>';
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  mermaid.parse.mockReset().mockResolvedValue({});
  mermaid.render.mockReset().mockResolvedValue({ svg: SVG });
});

describe("drawFigure", () => {
  it("makes an image of the drawing in its own size, nothing of it lost", async () => {
    const figure = await drawFigure("graph LR; A-->B");
    expect(figure).toMatchObject({ width: 121, height: 60 });
    expect(figure?.src).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(SVG)}`);
  });
  it("asks for strict and for a font it can measure, after whatever the source sets", async () => {
    const source = '%%{init: {"fontFamily": "Nowhere"}}%%\ngraph LR; A-->B';
    await drawFigure(source);
    expect(mermaid.initialize).toHaveBeenCalledWith({ startOnLoad: false, securityLevel: "strict" });
    const text = String(mermaid.render.mock.calls[0]?.[1]);
    expect(text.startsWith(source)).toBe(true);
    expect(text.slice(source.length)).toContain('"fontFamily":"sans-serif"');
    expect(mermaid.parse.mock.calls[0]?.[0]).toBe(text);
  });
  it("draws nothing of a source it cannot read, or when the drawing fails or has no size", async () => {
    mermaid.parse.mockResolvedValueOnce(false);
    expect(await drawFigure("nonsense")).toBeNull();
    expect(mermaid.render).not.toHaveBeenCalled();
    mermaid.render.mockRejectedValueOnce(new Error("no"));
    expect(await drawFigure("graph LR")).toBeNull();
    mermaid.render.mockResolvedValueOnce({ svg: "<svg></svg>" });
    expect(await drawFigure("graph LR")).toBeNull();
  });
});

describe("svgSize", () => {
  it.each([
    ['<svg viewBox=" 0 0 5 7 ">', { width: 5, height: 7 }],
    ['<svg viewBox="0,0,0.5,0.2">', { width: 1, height: 1 }],
  ])("reads %s", (svg, size) => expect(svgSize(svg)).toEqual(size));
  it.each([
    '<svg viewBox="0 0 0 5">',
    '<svg viewBox="0 0 5 0">',
    '<svg viewBox="0 0 -5 5">',
    '<svg viewBox="0 0 5 -5">',
    '<svg viewBox="0 0 a b">',
    '<svg viewBox="0 0 5">',
    "<svg>",
  ])("has none for %s", (svg) => expect(svgSize(svg)).toBeNull());
});
