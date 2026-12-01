import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import { readComposition } from "../../../plugins/composeLayers/composition";
import LayerHandles from "../../../plugins/composeLayers/LayerHandles.vue";
import { loseCapture } from "../loseCapture";

// The document is 400 x 200 px, shown at 200 x 100 on screen: one screen pixel is two document pixels.
const SCREEN = { width: 200, height: 100 };
const { layers } = readComposition({
  width: 400,
  height: 200,
  layers: [
    { kind: "fill", name: "back" },
    { kind: "fill", name: "card", x: 100, y: 50, width: 100, height: 50 },
    { kind: "fill", name: "pinned", x: 300, y: 0, width: 100, height: 100, locked: true },
  ],
}).composition;

const originalCapture = Element.prototype.setPointerCapture;
beforeEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(SCREEN));
});
afterEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: originalCapture, configurable: true });
  vi.restoreAllMocks();
});

const handles = (selected: number | null) => mount(LayerHandles, { props: { layers, selected, width: 400, height: 200 } });
const lastBox = (wrapper: ReturnType<typeof handles>) => wrapper.emitted("update")?.at(-1)?.[0];
const CLOSE = 9;
function expectBox(actual: unknown, expected: Record<string, number>) {
  Object.entries(expected).forEach(([field, value]) => expect(actual).toHaveProperty(field, expect.closeTo(value, CLOSE)));
}

describe("LayerHandles", () => {
  it("picks the layer pressed on and moves it with the drag, in document pixels, kept on release", async () => {
    const wrapper = handles(null);
    const surface = wrapper.get('[data-testid="compose-handles"]');
    await surface.trigger("pointerdown", { clientX: 70, clientY: 35, pointerId: 1 });
    expect(wrapper.emitted("select")).toEqual([[1]]);
    await surface.trigger("pointermove", { clientX: 80, clientY: 30, pointerId: 1 });
    expect(lastBox(wrapper)).toEqual({ x: 120, y: 40, width: 100, height: 50, rotation: 0 });
    expect(wrapper.emitted("commit")).toBeUndefined();
    await surface.trigger("pointerup", { pointerId: 1 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("clears the selection on a press over nothing it can pick, and passes over a locked layer", async () => {
    const wrapper = handles(1);
    const surface = wrapper.get('[data-testid="compose-handles"]');
    // The locked layer is on top here; the press reaches the background under it.
    await surface.trigger("pointerdown", { clientX: 190, clientY: 10, pointerId: 1 });
    expect(wrapper.emitted("select")).toEqual([[0]]);
    await surface.trigger("pointerup", { pointerId: 1 });
    await surface.trigger("pointerdown", { clientX: 500, clientY: 500, pointerId: 2 });
    expect(wrapper.emitted("select")?.at(-1)).toEqual([null]);
  });

  it("resizes from a corner without picking what is under it", async () => {
    const wrapper = handles(1);
    await wrapper.get('[data-testid="compose-handle-se"]').trigger("pointerdown", { clientX: 100, clientY: 50, pointerId: 1 });
    await wrapper.get('[data-testid="compose-handles"]').trigger("pointermove", { clientX: 110, clientY: 60, pointerId: 1 });
    expect(wrapper.emitted("select")).toBeUndefined();
    expectBox(lastBox(wrapper), { x: 100, y: 50, width: 120, height: 70, rotation: 0 });
  });

  it("keeps a drag to the pointer that started it, and puts the layer back if the browser cancels it", async () => {
    const wrapper = handles(1);
    const surface = wrapper.get('[data-testid="compose-handles"]');
    await wrapper.get('[data-testid="compose-handle-move"]').trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 90, clientY: 37, pointerId: 2 });
    await surface.trigger("pointerup", { pointerId: 2 });
    expect(wrapper.emitted("update")).toBeUndefined();
    expect(wrapper.emitted("commit")).toBeUndefined();
    await surface.trigger("pointermove", { clientX: 90, clientY: 37, pointerId: 1 });
    await surface.trigger("pointercancel", { pointerId: 1 });
    expect(lastBox(wrapper)).toEqual({ x: 100, y: 50, width: 100, height: 50, rotation: 0 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("moves, resizes and turns from the keyboard, further with Shift", async () => {
    const wrapper = handles(1);
    await wrapper.get('[data-testid="compose-handle-move"]').trigger("keydown", { key: "ArrowRight" });
    expect(lastBox(wrapper)).toMatchObject({ x: 101, y: 50 });
    await wrapper.get('[data-testid="compose-handle-se"]').trigger("keydown", { key: "ArrowDown", shiftKey: true });
    expectBox(lastBox(wrapper), { width: 100, height: 60 });
    await wrapper.get('[data-testid="compose-handle-rotate"]').trigger("keydown", { key: "ArrowLeft", shiftKey: true });
    expect(lastBox(wrapper)).toMatchObject({ rotation: -15 });
    await wrapper.get('[data-testid="compose-handle-rotate"]').trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("update")).toHaveLength(3);
    expect(wrapper.emitted("commit")).toHaveLength(3);
  });

  it("outlines a locked layer without handles, and shows nothing with no selection", () => {
    const locked = handles(2);
    expect(locked.get('[data-testid="compose-outline"]').attributes("stroke-dasharray")).toBe("4 3");
    expect(locked.find('[data-testid="compose-handle-move"]').exists()).toBe(false);
    expect(handles(null).find('[data-testid="compose-outline"]').exists()).toBe(false);
  });

  it("keeps what was dragged when it is removed mid-drag", async () => {
    const onCommit = vi.fn();
    const wrapper = mount(LayerHandles, { props: { layers, selected: 1, width: 400, height: 200, onCommit } });
    await wrapper.get('[data-testid="compose-handle-move"]').trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 1 });
    wrapper.unmount();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("ends a drag whose capture is lost with no release, keeping it, and takes the next drag", async () => {
    const wrapper = handles(1);
    const surface = wrapper.get('[data-testid="compose-handles"]');
    const grip = wrapper.get('[data-testid="compose-handle-move"]');
    await grip.trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 90, clientY: 37, pointerId: 1 });
    await loseCapture(grip.element, 1);
    expect(lastBox(wrapper)).toEqual({ x: 130, y: 50, width: 100, height: 50, rotation: 0 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
    await grip.trigger("pointerdown", { clientX: 75, clientY: 37, pointerId: 2 });
    await surface.trigger("pointermove", { clientX: 75, clientY: 47, pointerId: 2 });
    expect(lastBox(wrapper)).toEqual({ x: 100, y: 70, width: 100, height: 50, rotation: 0 });
    await surface.trigger("pointerup", { pointerId: 2 });
    await loseCapture(grip.element, 2);
    expect(wrapper.emitted("commit")).toHaveLength(2);
  });
});
