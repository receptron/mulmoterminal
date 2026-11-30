import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import { emptyAlpha, invertAlpha, paintStroke, type BrushTool } from "../../../plugins/retouchPhoto/brush";
import { brushAlpha, brushShape, normalizeShape, type BrushShape } from "../../../plugins/retouchPhoto/masks";
import BrushCanvas from "../../../plugins/retouchPhoto/BrushCanvas.vue";

const WIDTH_PX = 200;
const HEIGHT_PX = 100;
const blank = brushShape(emptyAlpha(16, 8));
const tool: BrushTool = { size: 5, softness: 0, erase: false };

const originalCapture = Element.prototype.setPointerCapture;

beforeEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: WIDTH_PX, height: HEIGHT_PX }));
});

afterEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: originalCapture, configurable: true });
  vi.restoreAllMocks();
});

const layer = (shape: BrushShape = blank, onCommit = vi.fn()) => mount(BrushCanvas, { props: { shape, tool, aspect: 2, name: "face", onCommit } });
const lastShape = (wrapper: ReturnType<typeof layer>): BrushShape | undefined => {
  const [shape] = wrapper.emitted("update")?.at(-1) ?? [];
  const read = normalizeShape(shape);
  return read?.kind === "brush" ? read : undefined;
};

describe("BrushCanvas", () => {
  it("paints where the pointer goes down and along where it moves, as a stroke from point to point, and keeps it on release", async () => {
    const onCommit = vi.fn();
    const wrapper = layer(blank, onCommit);
    const surface = wrapper.get('[data-testid="retouch-brush-canvas"]');
    await surface.trigger("pointerdown", { clientX: 20, clientY: 50, pointerId: 1 });
    const map = brushAlpha(blank);
    if (!map) throw new Error("blank brush unreadable");
    const dabbed = paintStroke(map, [0.1, 0.5], [0.1, 0.5], tool);
    expect(lastShape(wrapper)).toEqual(brushShape(dabbed));
    await surface.trigger("pointermove", { clientX: 180, clientY: 50, pointerId: 1 });
    expect(lastShape(wrapper)).toEqual(brushShape(paintStroke(dabbed, [0.1, 0.5], [0.9, 0.5], tool)));
    expect(onCommit).not.toHaveBeenCalled();
    await surface.trigger("pointerup", { pointerId: 1 });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("paints the rest of a stroke on a change made outside it, such as Invert from another finger", async () => {
    const wrapper = layer();
    const surface = wrapper.get('[data-testid="retouch-brush-canvas"]');
    await surface.trigger("pointerdown", { clientX: 20, clientY: 50, pointerId: 1 });
    const dabbed = lastShape(wrapper);
    const map = dabbed && brushAlpha(dabbed);
    if (!map) throw new Error("no stroke");
    await wrapper.setProps({ shape: brushShape(invertAlpha(map)) });
    await surface.trigger("pointermove", { clientX: 30, clientY: 50, pointerId: 1 });
    const after = lastShape(wrapper);
    const values = after && brushAlpha(after)?.values;
    // A far corner stays as Invert left it, not as the stroke's starting map had it.
    expect(values?.[0]).toBe(255);
  });

  it("paints for the frame as shown, which differs from the grid once the photo is turned", async () => {
    const wrapper = mount(BrushCanvas, { props: { shape: blank, tool: { ...tool, size: 20 }, aspect: 0.5, name: "face" } });
    await wrapper.get('[data-testid="retouch-brush-canvas"]').trigger("pointerdown", { clientX: 100, clientY: 50, pointerId: 1 });
    const map = brushAlpha(blank);
    if (!map) throw new Error("blank brush unreadable");
    const asShown = brushShape(paintStroke(map, [0.5, 0.5], [0.5, 0.5], { ...tool, size: 20 }, 0.5));
    expect(lastShape(wrapper)).toEqual(asShown);
    expect(asShown).not.toEqual(brushShape(paintStroke(map, [0.5, 0.5], [0.5, 0.5], { ...tool, size: 20 })));
  });

  it("keeps a change made outside a stroke when the browser then cancels the stroke", async () => {
    const onCommit = vi.fn();
    const wrapper = layer(blank, onCommit);
    const surface = wrapper.get('[data-testid="retouch-brush-canvas"]');
    await surface.trigger("pointerdown", { clientX: 20, clientY: 50, pointerId: 1 });
    const map = brushAlpha(lastShape(wrapper) ?? blank);
    if (!map) throw new Error("no stroke");
    const inverted = brushShape(invertAlpha(map));
    await wrapper.setProps({ shape: inverted });
    await surface.trigger("pointercancel", { pointerId: 1 });
    expect(lastShape(wrapper)).toEqual(inverted);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("keeps a stroke to the pointer that started it", async () => {
    const wrapper = layer();
    const surface = wrapper.get('[data-testid="retouch-brush-canvas"]');
    await surface.trigger("pointerdown", { clientX: 20, clientY: 50, pointerId: 1 });
    const count = wrapper.emitted("update")?.length;
    await surface.trigger("pointerdown", { clientX: 100, clientY: 50, pointerId: 2 });
    await surface.trigger("pointermove", { clientX: 150, clientY: 50, pointerId: 2 });
    await surface.trigger("pointerup", { pointerId: 2 });
    expect(wrapper.emitted("update")).toHaveLength(count ?? 0);
    expect(wrapper.emitted("commit")).toBeUndefined();
  });

  it("puts the painting back as it was, and keeps that, when the browser cancels the stroke", async () => {
    const onCommit = vi.fn();
    const wrapper = layer(blank, onCommit);
    const surface = wrapper.get('[data-testid="retouch-brush-canvas"]');
    await surface.trigger("pointerdown", { clientX: 20, clientY: 50, pointerId: 1 });
    await surface.trigger("pointercancel", { pointerId: 1 });
    expect(lastShape(wrapper)).toEqual(blank);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("keeps what was painted when removed mid-stroke, and commits nothing when idle", async () => {
    const onCommit = vi.fn();
    const wrapper = layer(blank, onCommit);
    await wrapper.get('[data-testid="retouch-brush-canvas"]').trigger("pointerdown", { clientX: 20, clientY: 50, pointerId: 1 });
    wrapper.unmount();
    expect(onCommit).toHaveBeenCalledTimes(1);
    const idle = vi.fn();
    layer(blank, idle).unmount();
    expect(idle).not.toHaveBeenCalled();
  });

  it("shows the brush's outline under the pointer, sized to the long side, dashed for erasing", async () => {
    const wrapper = layer();
    const surface = wrapper.get('[data-testid="retouch-brush-canvas"]');
    expect(wrapper.find('[data-testid="retouch-brush-cursor"]').exists()).toBe(false);
    await surface.trigger("pointermove", { clientX: 50, clientY: 25, pointerId: 1 });
    const cursor = wrapper.get('[data-testid="retouch-brush-cursor"]');
    expect(cursor.attributes("style")).toContain("left: 25%");
    expect(cursor.attributes("style")).toContain("width: 10%");
    await wrapper.setProps({ tool: { ...tool, erase: true }, aspect: 0.5 });
    expect(wrapper.get('[data-testid="retouch-brush-cursor"]').classes()).toContain("border-dashed");
    expect(wrapper.get('[data-testid="retouch-brush-cursor"]').attributes("style")).toContain("width: 20%");
    expect(wrapper.emitted("update")).toBeUndefined();
    await surface.trigger("pointerleave");
    expect(wrapper.find('[data-testid="retouch-brush-cursor"]').exists()).toBe(false);
  });
});
