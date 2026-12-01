import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import TransformHandles from "../../../plugins/drawVector/TransformHandles.vue";
import { loseCapture } from "../loseCapture";

// The view box is 400 x 200, shown at 200 x 100 on screen: one screen pixel is two drawing units.
const SCREEN = { width: 200, height: 100 };
const CLOSE = 9;
const { objects } = readDrawing({
  width: 400,
  height: 200,
  objects: [
    { kind: "rect", name: "back", width: 400, height: 200, x: 200, y: 100 },
    { kind: "rect", name: "card", width: 100, height: 50, x: 150, y: 75 },
    { kind: "rect", name: "pinned", width: 100, height: 100, x: 350, y: 50, locked: true },
  ],
}).drawing;

const originalCapture = Element.prototype.setPointerCapture;
beforeEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(SCREEN));
});
afterEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: originalCapture, configurable: true });
  vi.restoreAllMocks();
});

const handles = (selected: number | null, onCommit = vi.fn()) => mount(TransformHandles, { props: { objects, selected, width: 400, height: 200, onCommit } });
const lastTransform = (wrapper: ReturnType<typeof handles>) => wrapper.emitted("update")?.at(-1)?.[0];

describe("TransformHandles", () => {
  it("picks the object pressed on and moves it with the drag, in drawing units, kept on release", async () => {
    const wrapper = handles(null);
    const surface = wrapper.get('[data-testid="draw-handles"]');
    await surface.trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 1 });
    expect(wrapper.emitted("select")).toEqual([[1, false]]);
    await surface.trigger("pointermove", { clientX: 80, clientY: 40, pointerId: 1 });
    expect(lastTransform(wrapper)).toEqual({ x: 160, y: 81, rotation: 0, scaleX: 1, scaleY: 1 });
    await surface.trigger("pointerup", { pointerId: 2 });
    expect(wrapper.emitted("commit")).toBeUndefined();
    await surface.trigger("pointerup", { pointerId: 1 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("passes over a locked object to what is under it, and clears the selection on nothing", async () => {
    const wrapper = handles(1);
    const surface = wrapper.get('[data-testid="draw-handles"]');
    await surface.trigger("pointerdown", { clientX: 175, clientY: 25, pointerId: 1 });
    expect(wrapper.emitted("select")).toEqual([[0, false]]);
    await surface.trigger("pointerup", { pointerId: 1 });
    await surface.trigger("pointerdown", { clientX: 900, clientY: 900, pointerId: 2 });
    expect(wrapper.emitted("select")?.at(-1)).toEqual([null, false]);
  });

  it("scales from a corner without picking what is under it", async () => {
    const wrapper = handles(1);
    await wrapper.get('[data-testid="draw-handle-se"]').trigger("pointerdown", { clientX: 100, clientY: 50, pointerId: 1 });
    await wrapper.get('[data-testid="draw-handles"]').trigger("pointermove", { clientX: 125, clientY: 62.5, pointerId: 1 });
    expect(wrapper.emitted("select")).toBeUndefined();
    expect(lastTransform(wrapper)).toMatchObject({ scaleX: expect.closeTo(2, CLOSE), scaleY: expect.closeTo(2, CLOSE), x: 150, y: 75 });
  });

  it("puts the object back when the browser cancels the drag, and keeps what was dragged when removed mid-drag", async () => {
    const wrapper = handles(1);
    const surface = wrapper.get('[data-testid="draw-handles"]');
    await wrapper.get('[data-testid="draw-handle-move"]').trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 90, clientY: 37, pointerId: 1 });
    await surface.trigger("pointercancel", { pointerId: 1 });
    expect(lastTransform(wrapper)).toEqual({ x: 150, y: 75, rotation: 0, scaleX: 1, scaleY: 1 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
    const onCommit = vi.fn();
    const removed = handles(1, onCommit);
    await removed.get('[data-testid="draw-handle-move"]').trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 1 });
    removed.unmount();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("moves, scales and turns from the keyboard, further with Shift", async () => {
    const wrapper = handles(1);
    await wrapper.get('[data-testid="draw-handle-move"]').trigger("keydown", { key: "ArrowRight", shiftKey: true });
    expect(lastTransform(wrapper)).toMatchObject({ x: 160, y: 75 });
    await wrapper.get('[data-testid="draw-handle-se"]').trigger("keydown", { key: "ArrowRight" });
    expect(lastTransform(wrapper)).toMatchObject({ scaleX: expect.closeTo(51 / 50, CLOSE), scaleY: 1 });
    await wrapper.get('[data-testid="draw-handle-rotate"]').trigger("keydown", { key: "ArrowUp" });
    expect(lastTransform(wrapper)).toMatchObject({ rotation: 1 });
    await wrapper.get('[data-testid="draw-handle-rotate"]').trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("commit")).toHaveLength(3);
  });

  it("outlines a locked object without handles, and shows nothing with no selection", () => {
    const locked = handles(2);
    expect(locked.get('[data-testid="draw-outline"]').attributes("stroke-dasharray")).toBe("4 3");
    expect(locked.find('[data-testid="draw-handle-move"]').exists()).toBe(false);
    expect(handles(null).find('[data-testid="draw-outline"]').exists()).toBe(false);
  });

  it("adds or removes an object with Shift, moving nothing, and outlines every selected one", async () => {
    const wrapper = mount(TransformHandles, { props: { objects, selected: null, outlined: [0, 1], width: 400, height: 200 } });
    const surface = wrapper.get('[data-testid="draw-handles"]');
    await surface.trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 1, shiftKey: true });
    await surface.trigger("pointermove", { clientX: 90, clientY: 37, pointerId: 1 });
    expect(wrapper.emitted("select")).toEqual([[1, true]]);
    expect(wrapper.emitted("update")).toBeUndefined();
    await surface.trigger("pointerdown", { clientX: 900, clientY: 900, pointerId: 2, shiftKey: true });
    expect(wrapper.emitted("select")).toHaveLength(1);
    expect(wrapper.find('[data-testid="draw-outline-0"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="draw-outline-1"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="draw-handle-move"]').exists()).toBe(false);
  });

  it("ends a drag whose capture is lost with no release, keeping it, and takes the next drag", async () => {
    const wrapper = handles(1);
    const surface = wrapper.get('[data-testid="draw-handles"]');
    const grip = wrapper.get('[data-testid="draw-handle-move"]');
    await grip.trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 80, clientY: 40, pointerId: 1 });
    await loseCapture(grip.element, 1);
    expect(lastTransform(wrapper)).toEqual({ x: 160, y: 81, rotation: 0, scaleX: 1, scaleY: 1 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
    await grip.trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 2 });
    await surface.trigger("pointermove", { clientX: 70, clientY: 37, pointerId: 2 });
    expect(lastTransform(wrapper)).toEqual({ x: 140, y: 75, rotation: 0, scaleX: 1, scaleY: 1 });
    await surface.trigger("pointerup", { pointerId: 2 });
    await loseCapture(grip.element, 2);
    expect(wrapper.emitted("commit")).toHaveLength(2);
  });
});
