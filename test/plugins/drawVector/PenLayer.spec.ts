import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import type { PathObject } from "../../../plugins/drawVector/objects";
import PenLayer from "../../../plugins/drawVector/PenLayer.vue";
import { loseCapture } from "../loseCapture";

const SCREEN = { width: 200, height: 100 };
const [first] = readDrawing({
  width: 400,
  height: 200,
  objects: [
    {
      kind: "path",
      name: "line",
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
    },
  ],
}).drawing.objects;
if (first?.kind !== "path") throw new Error("no path");
const line: PathObject = first;

const originalCapture = Element.prototype.setPointerCapture;
beforeEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(SCREEN));
});
afterEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: originalCapture, configurable: true });
  vi.restoreAllMocks();
});

const pen = (path: PathObject | null, onCommit = vi.fn()) => mount(PenLayer, { props: { path, width: 400, height: 200, onCommit } });

describe("PenLayer", () => {
  it("adds a point on a press, pulls its curve while held, and keeps it on release", async () => {
    const wrapper = pen(null);
    const surface = wrapper.get('[data-testid="draw-pen"]');
    await surface.trigger("pointerdown", { clientX: 30, clientY: 20, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 40, clientY: 20, pointerId: 2 });
    await surface.trigger("pointermove", { clientX: 40, clientY: 25, pointerId: 1 });
    await surface.trigger("pointerup", { pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 90, clientY: 90, pointerId: 1 });
    expect(wrapper.emitted("add")).toEqual([[{ x: 60, y: 40 }]]);
    expect(wrapper.emitted("pull")).toEqual([[{ x: 80, y: 50 }]]);
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("closes the path on a press at its first point instead of adding one", async () => {
    const wrapper = pen(line);
    await wrapper.get('[data-testid="draw-pen"]').trigger("pointerdown", { clientX: 51, clientY: 50, pointerId: 1 });
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect(wrapper.emitted("add")).toBeUndefined();
  });

  it("finishes on Enter or Escape, and keeps a point cut short by removal", async () => {
    const wrapper = pen(line);
    await wrapper.get('[data-testid="draw-pen"]').trigger("keydown", { key: "Enter" });
    await wrapper.get('[data-testid="draw-pen"]').trigger("keydown", { key: "Escape" });
    await wrapper.get('[data-testid="draw-pen"]').trigger("keydown", { key: "a" });
    expect(wrapper.emitted("finish")).toHaveLength(2);
    const onCommit = vi.fn();
    const removed = pen(null, onCommit);
    await removed.get('[data-testid="draw-pen"]').trigger("pointerdown", { clientX: 30, clientY: 20, pointerId: 1 });
    removed.unmount();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("is focused when it appears, so Enter or Escape ends the pen at once", () => {
    const wrapper = mount(PenLayer, { props: { path: null, width: 400, height: 200 }, attachTo: document.body });
    expect(document.activeElement).toBe(wrapper.get('[data-testid="draw-pen"]').element);
    wrapper.unmount();
  });

  it("reports a cancelled press as a cancel, not a kept point, and only for its own pointer", async () => {
    const wrapper = pen(null);
    const surface = wrapper.get('[data-testid="draw-pen"]');
    await surface.trigger("pointerdown", { clientX: 30, clientY: 20, pointerId: 1 });
    await surface.trigger("pointercancel", { pointerId: 2 });
    expect(wrapper.emitted("cancel")).toBeUndefined();
    await surface.trigger("pointercancel", { pointerId: 1 });
    expect(wrapper.emitted("cancel")).toHaveLength(1);
    expect(wrapper.emitted("commit")).toBeUndefined();
  });

  it("keeps a point whose capture is lost with no release, and takes the next press", async () => {
    const wrapper = pen(null);
    const surface = wrapper.get('[data-testid="draw-pen"]');
    await surface.trigger("pointerdown", { clientX: 30, clientY: 20, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 40, clientY: 25, pointerId: 1 });
    await loseCapture(surface.element, 1);
    expect(wrapper.emitted("commit")).toHaveLength(1);
    expect(wrapper.emitted("cancel")).toBeUndefined();
    await surface.trigger("pointerdown", { clientX: 60, clientY: 20, pointerId: 2 });
    expect(wrapper.emitted("add")).toEqual([[{ x: 60, y: 40 }], [{ x: 120, y: 40 }]]);
    await surface.trigger("pointerup", { pointerId: 2 });
    await loseCapture(surface.element, 2);
    expect(wrapper.emitted("commit")).toHaveLength(2);
  });
});
