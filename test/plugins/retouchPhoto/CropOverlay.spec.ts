import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import { dragCrop, type CropRect } from "../../../plugins/retouchPhoto/crop";
import CropOverlay from "../../../plugins/retouchPhoto/CropOverlay.vue";
import { loseCapture } from "../loseCapture";

const OVERLAY_WIDTH_PX = 200;
const OVERLAY_HEIGHT_PX = 100;
const rect: CropRect = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
const lock = { ratio: 1, frameWidth: 2, frameHeight: 1 };

const originalCapture = Element.prototype.setPointerCapture;

beforeEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: OVERLAY_WIDTH_PX, height: OVERLAY_HEIGHT_PX }));
});

afterEach(() => {
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: originalCapture, configurable: true });
  vi.restoreAllMocks();
});

function overlay(withLock: typeof lock | null = null) {
  return mount(CropOverlay, { props: { rect, lock: withLock, label: "Crop area" } });
}

describe("CropOverlay", () => {
  it("places the box at the crop, in percent of the overlay", () => {
    const box = overlay().get('[data-testid="retouch-crop-box"]');
    expect(box.attributes("style")).toContain("left: 20%");
    expect(box.attributes("style")).toContain("width: 40%");
    expect(box.attributes("aria-label")).toBe("Crop area");
    expect(box.attributes("tabindex")).toBe("0");
  });

  it.each([
    ["the box", "retouch-crop-box", "move"],
    ["the bottom-right corner", "retouch-crop-se", "se"],
    ["the top-left corner", "retouch-crop-nw", "nw"],
  ] as const)("drags %s by the pointer's travel as a fraction of the overlay, and commits on release", async (_label, testId, handle) => {
    const wrapper = overlay(lock);
    await wrapper.get(`[data-testid="${testId}"]`).trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
    await wrapper.get('[data-testid="retouch-crop-box"]').trigger("pointermove", { clientX: 30, clientY: 20, pointerId: 1 });
    expect(wrapper.emitted("update")?.at(-1)).toEqual([dragCrop(rect, handle, 20 / OVERLAY_WIDTH_PX, 10 / OVERLAY_HEIGHT_PX, lock)]);
    expect(wrapper.emitted("commit")).toBeUndefined();
    await wrapper.get('[data-testid="retouch-crop-box"]').trigger("pointerup", { pointerId: 1 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("keeps a drag to the pointer that started it, ignoring a second one", async () => {
    const wrapper = overlay();
    const box = wrapper.get('[data-testid="retouch-crop-box"]');
    await box.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
    await wrapper.get('[data-testid="retouch-crop-se"]').trigger("pointerdown", { clientX: 100, clientY: 90, pointerId: 2 });
    await box.trigger("pointermove", { clientX: 200, clientY: 100, pointerId: 2 });
    await box.trigger("pointerup", { pointerId: 2 });
    expect(wrapper.emitted("update")).toBeUndefined();
    expect(wrapper.emitted("commit")).toBeUndefined();
    await box.trigger("pointermove", { clientX: 30, clientY: 20, pointerId: 1 });
    expect(wrapper.emitted("update")?.at(-1)).toEqual([dragCrop(rect, "move", 20 / OVERLAY_WIDTH_PX, 10 / OVERLAY_HEIGHT_PX, null)]);
    await box.trigger("pointerup", { pointerId: 1 });
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("puts the crop back and keeps where it started when the browser cancels the drag", async () => {
    const wrapper = overlay();
    const box = wrapper.get('[data-testid="retouch-crop-box"]');
    await box.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
    await box.trigger("pointermove", { clientX: 30, clientY: 20, pointerId: 1 });
    await box.trigger("pointercancel", { pointerId: 1 });
    expect(wrapper.emitted("update")?.at(-1)).toEqual([rect]);
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("keeps a drag in progress when the box is removed before the pointer is released", async () => {
    const onCommit = vi.fn();
    const wrapper = mount(CropOverlay, { props: { rect, lock: null, label: "Crop area", onCommit } });
    const box = wrapper.get('[data-testid="retouch-crop-box"]');
    await box.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
    await box.trigger("pointermove", { clientX: 30, clientY: 20, pointerId: 1 });
    wrapper.unmount();
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("commits nothing on removal when no drag is in progress", () => {
    const onCommit = vi.fn();
    mount(CropOverlay, { props: { rect, lock: null, label: "Crop area", onCommit } }).unmount();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("asks the browser not to pan or zoom while a finger drags the crop", () => {
    expect(overlay().get('[data-testid="retouch-crop-box"]').classes()).toContain("touch-none");
  });

  it("ignores pointer moves that did not start on the crop", async () => {
    const wrapper = overlay();
    await wrapper.get('[data-testid="retouch-crop-box"]').trigger("pointermove", { clientX: 30, clientY: 20, pointerId: 1 });
    await wrapper.get('[data-testid="retouch-crop-box"]').trigger("pointerup", { pointerId: 1 });
    expect(wrapper.emitted("update")).toBeUndefined();
    expect(wrapper.emitted("commit")).toBeUndefined();
  });

  it.each([
    ["ArrowRight", false, dragCrop(rect, "move", 0.01, 0, null)],
    ["ArrowUp", false, dragCrop(rect, "move", 0, -0.01, null)],
    ["ArrowDown", true, dragCrop(rect, "se", 0, 0.01, null)],
    ["ArrowLeft", true, dragCrop(rect, "se", -0.01, 0, null)],
  ])("moves with %s (Shift %s resizes instead) and commits at once", async (key, shiftKey, expected) => {
    const wrapper = overlay();
    await wrapper.get('[data-testid="retouch-crop-box"]').trigger("keydown", { key, shiftKey });
    expect(wrapper.emitted("update")?.at(-1)).toEqual([expected]);
    expect(wrapper.emitted("commit")).toHaveLength(1);
  });

  it("keeps every corner handle inside the box, where a crop touching the frame's edge cannot clip it", () => {
    const corners = overlay()
      .findAll('[data-testid^="retouch-crop-"]')
      .filter((handle) => /-(nw|ne|sw|se)$/.test(handle.attributes("data-testid") ?? ""));
    expect(corners).toHaveLength(4);
    corners.forEach((corner) =>
      expect(
        corner.classes().filter((name) => /^-(left|right|top|bottom)-/.test(name)),
        corner.attributes("data-testid"),
      ).toEqual([]),
    );
  });

  it("leaves other keys alone", async () => {
    const wrapper = overlay();
    await wrapper.get('[data-testid="retouch-crop-box"]').trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("update")).toBeUndefined();
  });

  it("ends a drag whose capture is lost with no release, keeping it, and takes the next drag", async () => {
    const wrapper = overlay();
    const box = wrapper.get('[data-testid="retouch-crop-box"]');
    const corner = wrapper.get('[data-testid="retouch-crop-se"]');
    await corner.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
    await box.trigger("pointermove", { clientX: 30, clientY: 20, pointerId: 1 });
    await loseCapture(corner.element, 1);
    expect(wrapper.emitted("update")?.at(-1)).toEqual([dragCrop(rect, "se", 20 / OVERLAY_WIDTH_PX, 10 / OVERLAY_HEIGHT_PX, null)]);
    expect(wrapper.emitted("commit")).toHaveLength(1);
    await box.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 2 });
    await box.trigger("pointermove", { clientX: 30, clientY: 20, pointerId: 2 });
    expect(wrapper.emitted("update")?.at(-1)).toEqual([dragCrop(rect, "move", 20 / OVERLAY_WIDTH_PX, 10 / OVERLAY_HEIGHT_PX, null)]);
    await box.trigger("pointerup", { pointerId: 2 });
    await loseCapture(box.element, 2);
    expect(wrapper.emitted("commit")).toHaveLength(2);
  });
});
