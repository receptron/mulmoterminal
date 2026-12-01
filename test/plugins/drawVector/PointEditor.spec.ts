import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import { readDrawing } from "../../../plugins/drawVector/drawing";
import type { PathObject } from "../../../plugins/drawVector/objects";
import PointEditor from "../../../plugins/drawVector/PointEditor.vue";
import { loseCapture } from "../loseCapture";

// The view box is 400 x 200, shown at 200 x 100: one screen pixel is two drawing units.
const SCREEN = { width: 200, height: 100 };
const [first] = readDrawing({
  width: 400,
  height: 200,
  objects: [
    {
      kind: "path",
      name: "wave",
      x: 100,
      y: 100,
      points: [
        { x: 0, y: 0, in: { x: -20, y: 0 }, out: { x: 20, y: 0 } },
        { x: 100, y: 0 },
      ],
    },
  ],
}).drawing.objects;
if (first?.kind !== "path") throw new Error("no path");
const wave: PathObject = first;

const originalCapture = Element.prototype.setPointerCapture;
beforeEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(SCREEN));
});
afterEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: originalCapture, configurable: true });
  vi.restoreAllMocks();
});

const editor = (selectedPoint: number | null = null, onCommit = vi.fn()) =>
  mount(PointEditor, { props: { path: wave, selectedPoint, width: 400, height: 200, onCommit } });
const lastPath = (wrapper: ReturnType<typeof editor>) => wrapper.emitted("update")?.at(-1)?.[0];
const CLOSE = 9;
const near = (x: number, y: number) => ({ x: expect.closeTo(x, CLOSE), y: expect.closeTo(y, CLOSE) });

describe("PointEditor", () => {
  it("shows every anchor and handle, and chooses an anchor when it is pressed", async () => {
    const wrapper = editor();
    expect(wrapper.findAll('[data-testid^="draw-grip-"]').map((grip) => grip.attributes("data-testid"))).toEqual([
      "draw-grip-in-0",
      "draw-grip-out-0",
      "draw-grip-anchor-0",
      "draw-grip-anchor-1",
    ]);
    await wrapper.get('[data-testid="draw-grip-anchor-1"]').trigger("pointerdown", { clientX: 100, clientY: 50, pointerId: 1 });
    expect(wrapper.emitted("selectPoint")).toEqual([[1]]);
  });

  it("drags an anchor in drawing units, kept on release, and only for the pointer that started it", async () => {
    const wrapper = editor();
    const surface = wrapper.get('[data-testid="draw-point-editor"]');
    await wrapper.get('[data-testid="draw-grip-anchor-1"]').trigger("pointerdown", { clientX: 100, clientY: 50, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 110, clientY: 40, pointerId: 2 });
    expect(wrapper.emitted("update")).toBeUndefined();
    await surface.trigger("pointermove", { clientX: 110, clientY: 40, pointerId: 1 });
    expect(lastPath(wrapper)).toMatchObject({ points: [near(0, 0), near(120, -20)] });
    await surface.trigger("pointerup", { pointerId: 1 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("drags a handle with its opposite in line, or alone with Alt", async () => {
    const wrapper = editor();
    const surface = wrapper.get('[data-testid="draw-point-editor"]');
    await wrapper.get('[data-testid="draw-grip-out-0"]').trigger("pointerdown", { clientX: 60, clientY: 50, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 50, clientY: 60, pointerId: 1 });
    expect(lastPath(wrapper)).toMatchObject({ points: [{ out: near(0, 20), in: near(0, -20) }, near(100, 0)] });
    await surface.trigger("pointermove", { clientX: 50, clientY: 60, pointerId: 1, altKey: true });
    expect(lastPath(wrapper)).toMatchObject({ points: [{ out: near(0, 20), in: near(-20, 0) }, near(100, 0)] });
  });

  it("puts the path back when the browser cancels, and keeps a drag cut short by removal", async () => {
    const wrapper = editor();
    await wrapper.get('[data-testid="draw-grip-anchor-0"]').trigger("pointerdown", { clientX: 50, clientY: 50, pointerId: 1 });
    await wrapper.get('[data-testid="draw-point-editor"]').trigger("pointermove", { clientX: 70, clientY: 50, pointerId: 1 });
    await wrapper.get('[data-testid="draw-point-editor"]').trigger("pointercancel", { pointerId: 1 });
    expect(lastPath(wrapper)).toEqual(wave);
    const onCommit = vi.fn();
    const removed = editor(null, onCommit);
    await removed.get('[data-testid="draw-grip-anchor-0"]').trigger("pointerdown", { clientX: 50, clientY: 50, pointerId: 1 });
    removed.unmount();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("nudges with the arrow keys, deletes an anchor with Delete, and clears the choice on an empty press", async () => {
    const wrapper = editor(0);
    await wrapper.get('[data-testid="draw-grip-anchor-1"]').trigger("keydown", { key: "ArrowDown", shiftKey: true });
    expect(lastPath(wrapper)).toMatchObject({
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 10 },
      ],
    });
    await wrapper.get('[data-testid="draw-grip-anchor-1"]').trigger("keydown", { key: "Delete" });
    expect(wrapper.emitted("remove")).toEqual([[1]]);
    await wrapper.get('[data-testid="draw-grip-out-0"]').trigger("keydown", { key: "Delete" });
    expect(wrapper.emitted("remove")).toHaveLength(1);
    await wrapper.get('[data-testid="draw-point-editor"]').trigger("pointerdown", { clientX: 5, clientY: 5, pointerId: 3 });
    expect(wrapper.emitted("selectPoint")?.at(-1)).toEqual([null]);
    expect(wrapper.get('[data-testid="draw-grip-anchor-0"]').attributes("aria-pressed")).toBe("true");
  });

  it("keeps the chosen point while another pointer presses empty space during a drag", async () => {
    const wrapper = editor(1);
    await wrapper.get('[data-testid="draw-grip-anchor-1"]').trigger("pointerdown", { clientX: 100, clientY: 50, pointerId: 1 });
    await wrapper.get('[data-testid="draw-point-editor"]').trigger("pointerdown", { clientX: 5, clientY: 5, pointerId: 2 });
    expect(wrapper.emitted("selectPoint")).toEqual([[1]]);
  });

  it("ends a drag whose capture is lost with no release, keeping it, and takes the next drag", async () => {
    const wrapper = editor();
    const surface = wrapper.get('[data-testid="draw-point-editor"]');
    const anchor = wrapper.get('[data-testid="draw-grip-anchor-1"]');
    await anchor.trigger("pointerdown", { clientX: 100, clientY: 50, pointerId: 1 });
    await surface.trigger("pointermove", { clientX: 110, clientY: 40, pointerId: 1 });
    await loseCapture(anchor.element, 1);
    expect(lastPath(wrapper)).toMatchObject({ points: [near(0, 0), near(120, -20)] });
    expect(wrapper.emitted("commit")).toHaveLength(1);
    const first = wrapper.get('[data-testid="draw-grip-anchor-0"]');
    await first.trigger("pointerdown", { clientX: 50, clientY: 50, pointerId: 2 });
    await surface.trigger("pointermove", { clientX: 60, clientY: 50, pointerId: 2 });
    expect(lastPath(wrapper)).toMatchObject({ points: [near(20, 0), near(100, 0)] });
    await surface.trigger("pointerup", { pointerId: 2 });
    await loseCapture(first.element, 2);
    expect(wrapper.emitted("commit")).toHaveLength(2);
  });
});
