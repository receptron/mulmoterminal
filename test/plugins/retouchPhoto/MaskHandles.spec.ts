import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import { dragMaskHandle } from "../../../plugins/retouchPhoto/maskEditing";
import type { LinearShape, RadialShape } from "../../../plugins/retouchPhoto/masks";
import MaskHandles from "../../../plugins/retouchPhoto/MaskHandles.vue";
import { loseCapture } from "../loseCapture";

const WIDTH_PX = 200;
const HEIGHT_PX = 100;
const ASPECT = WIDTH_PX / HEIGHT_PX;
const sky: LinearShape = { kind: "linear", x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 };
const face: RadialShape = { kind: "radial", cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.3, angle: 0, feather: 50, invert: false };

const originalCapture = Element.prototype.setPointerCapture;

beforeEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: WIDTH_PX, height: HEIGHT_PX }));
});

afterEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: originalCapture, configurable: true });
  vi.restoreAllMocks();
});

const handles = (shape: LinearShape | RadialShape) => mount(MaskHandles, { props: { shape, aspect: ASPECT, name: "sky" } });

describe("MaskHandles", () => {
  it("draws a gradient's two ends and an ellipse's centre and two radii, named for the mask", () => {
    const linear = handles(sky);
    expect(linear.get('[data-testid="retouch-mask-handle-start"]').attributes("style")).toContain("left: 50%");
    expect(linear.get('[data-testid="retouch-mask-handle-end"]').attributes("style")).toContain("top: 50%");
    expect(linear.get('[data-testid="retouch-mask-handle-start"]').attributes("aria-label")).toBe("sky: full effect");
    const radial = handles(face);
    expect(radial.findAll('[data-testid^="retouch-mask-handle-"]').map((handle) => handle.attributes("data-testid"))).toEqual([
      "retouch-mask-handle-centre",
      "retouch-mask-handle-radiusX",
      "retouch-mask-handle-radiusY",
    ]);
  });

  it("draws a handle past the frame at its edge", () => {
    const wide = handles({ ...face, cx: 0.9, rx: 0.5 });
    expect(wide.get('[data-testid="retouch-mask-handle-radiusX"]').attributes("style")).toContain("left: 100%");
  });

  it("drags a handle from its true point by the pointer's travel, and commits on release", async () => {
    const wrapper = handles({ ...face, cx: 0.9, rx: 0.5 });
    const handle = wrapper.get('[data-testid="retouch-mask-handle-radiusX"]');
    await handle.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
    await handle.trigger("pointermove", { clientX: 30, clientY: 30, pointerId: 1 });
    // From 1.4 (drawn at the edge), not from 1.
    expect(wrapper.emitted("update")?.at(-1)).toEqual([dragMaskHandle({ ...face, cx: 0.9, rx: 0.5 }, "radiusX", 1.4 + 0.1, 0.5 + 0.2, ASPECT)]);
    expect(wrapper.emitted("commit")).toBeUndefined();
    await handle.trigger("pointerup", { pointerId: 1 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("keeps a drag to the pointer that started it, and puts the shape back, and keeps that, when the browser cancels it", async () => {
    const wrapper = handles(sky);
    const start = wrapper.get('[data-testid="retouch-mask-handle-start"]');
    await start.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
    await wrapper.get('[data-testid="retouch-mask-handle-end"]').trigger("pointerdown", { clientX: 50, clientY: 50, pointerId: 2 });
    await start.trigger("pointermove", { clientX: 90, clientY: 90, pointerId: 2 });
    expect(wrapper.emitted("update")).toBeUndefined();
    await start.trigger("pointermove", { clientX: 30, clientY: 10, pointerId: 1 });
    expect(wrapper.emitted("update")?.at(-1)).toEqual([{ ...sky, x1: 0.6 }]);
    expect(wrapper.emitted("commit")).toBeUndefined();
    await start.trigger("pointercancel", { pointerId: 1 });
    expect(wrapper.emitted("update")?.at(-1)).toEqual([sky]);
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("moves a handle with the arrow keys and keeps each step", async () => {
    const wrapper = handles(sky);
    await wrapper.get('[data-testid="retouch-mask-handle-end"]').trigger("keydown", { key: "ArrowDown" });
    expect(wrapper.emitted("update")?.at(-1)).toEqual([{ ...sky, y2: 0.51 }]);
    expect(wrapper.emitted("commit")).toHaveLength(1);
    await wrapper.get('[data-testid="retouch-mask-handle-end"]').trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("update")).toHaveLength(1);
  });

  it("keeps what was dragged when it is removed mid-drag, and commits nothing when no drag is in progress", async () => {
    const onCommit = vi.fn();
    const wrapper = mount(MaskHandles, { props: { shape: sky, aspect: ASPECT, name: "sky", onCommit } });
    await wrapper.get('[data-testid="retouch-mask-handle-start"]').trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
    wrapper.unmount();
    expect(onCommit).toHaveBeenCalledTimes(1);
    const idle = vi.fn();
    mount(MaskHandles, { props: { shape: sky, aspect: ASPECT, name: "sky", onCommit: idle } }).unmount();
    expect(idle).not.toHaveBeenCalled();
  });

  it("ends a drag whose capture is lost with no release, keeping it, and takes the next drag", async () => {
    const wrapper = handles(sky);
    const start = wrapper.get('[data-testid="retouch-mask-handle-start"]');
    await start.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
    await start.trigger("pointermove", { clientX: 30, clientY: 10, pointerId: 1 });
    await loseCapture(start.element, 1);
    expect(wrapper.emitted("update")?.at(-1)).toEqual([dragMaskHandle(sky, "start", 0.5 + 0.1, 0, ASPECT)]);
    expect(wrapper.emitted("commit")).toHaveLength(1);
    const end = wrapper.get('[data-testid="retouch-mask-handle-end"]');
    await end.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 2 });
    await end.trigger("pointermove", { clientX: 10, clientY: 30, pointerId: 2 });
    expect(wrapper.emitted("update")?.at(-1)).toEqual([dragMaskHandle(sky, "end", 0.5, 0.5 + 0.2, ASPECT)]);
    await end.trigger("pointerup", { pointerId: 2 });
    await loseCapture(end.element, 2);
    expect(wrapper.emitted("commit")).toHaveLength(2);
  });
});
