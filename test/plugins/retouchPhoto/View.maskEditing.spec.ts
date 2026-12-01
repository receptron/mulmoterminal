import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { loadGrantedImage, paintMaskOverlay, previewPixels } from "../../../plugins/retouchPhoto/canvasRender";
import { brushAlpha, MAX_MASKS, normalizeMasks } from "../../../plugins/retouchPhoto/masks";
import { alphaWeigher, BRUSH_LONG_SIDE } from "../../../plugins/retouchPhoto/brush";
import { newMask } from "../../../plugins/retouchPhoto/maskEditing";
import View from "../../../plugins/retouchPhoto/View.vue";
import { agentAdjustments, agentGeometry, compare, lastPaint, mountCard, resetCardMocks, resultWith, settle } from "./viewHarness";

vi.mock("../../../plugins/retouchPhoto/canvasRender", () => ({
  loadGrantedImage: vi.fn(),
  previewPixels: vi.fn(),
  thumbnailPixels: vi.fn(),
  paintPreview: vi.fn(),
  paintMaskOverlay: vi.fn(),
  saveFullResolution: vi.fn(),
}));

beforeEach(resetCardMocks);

describe("the retouchPhoto card", () => {
  describe("editing masks", () => {
    type Card = ReturnType<typeof mountCard>["wrapper"];
    const savedMasks = (wrapper: Card) => {
      const [update] = wrapper.emitted("updateResult")?.at(-1) ?? [];
      return update && typeof update === "object" && "viewState" in update ? update.viewState?.masks : undefined;
    };
    const slide = async (wrapper: Card, id: string, value: number) => {
      const slider = wrapper.get(`#${id}`);
      (slider.element as HTMLInputElement).value = String(value);
      await slider.trigger("input");
      await slider.trigger("change");
    };

    it("adds a mask, selects it, adjusts it with its own sliders and keeps it in viewState", async () => {
      const { wrapper } = mountCard();
      await settle();
      expect(wrapper.find('[data-testid="retouch-mask-editor"]').exists()).toBe(false);
      await wrapper.get('[data-testid="retouch-mask-add-radial"]').trigger("click");
      await settle();
      const added = newMask("radial", []);
      expect(savedMasks(wrapper)).toEqual([added]);
      expect(wrapper.get('[data-testid="retouch-mask-0"]').attributes("aria-pressed")).toBe("true");
      await slide(wrapper, "retouch-mask-exposure", 1.5);
      await settle();
      const brighter = { ...added, adjustments: { exposure: 1.5 } };
      expect(lastPaint()?.[6]).toEqual([brighter]);
      expect(lastPaint()?.[2]).toEqual(agentAdjustments);
      expect(savedMasks(wrapper)).toEqual([brighter]);
    });

    it("offers only light and colour sliders for a mask, and feather only for an ellipse", async () => {
      const { wrapper } = mountCard();
      await settle();
      await wrapper.get('[data-testid="retouch-mask-add-linear"]').trigger("click");
      expect(wrapper.find("#retouch-mask-saturation").exists()).toBe(true);
      expect(wrapper.find("#retouch-mask-sharpness").exists()).toBe(false);
      expect(wrapper.find("#retouch-mask-feather").exists()).toBe(false);
      await wrapper.get('[data-testid="retouch-mask-add-radial"]').trigger("click");
      await slide(wrapper, "retouch-mask-feather", 10);
      expect(savedMasks(wrapper)).toMatchObject([{ name: "gradient 1" }, { name: "ellipse 1", shape: { feather: 10 } }]);
    });

    it("renames, inverts and deletes the selected mask", async () => {
      const { wrapper } = mountCard();
      await settle();
      await wrapper.get('[data-testid="retouch-mask-add-radial"]').trigger("click");
      const name = wrapper.get("#retouch-mask-name");
      (name.element as HTMLInputElement).value = "  face  ";
      await name.trigger("change");
      expect(savedMasks(wrapper)).toMatchObject([{ name: "face" }]);
      (name.element as HTMLInputElement).value = "   ";
      await name.trigger("change");
      expect(savedMasks(wrapper)).toMatchObject([{ name: "face" }]);
      expect((name.element as HTMLInputElement).value).toBe("face");
      await wrapper.get('[data-testid="retouch-mask-invert"]').trigger("click");
      expect(savedMasks(wrapper)).toMatchObject([{ shape: { invert: true } }]);
      await wrapper.get('[data-testid="retouch-mask-remove"]').trigger("click");
      expect(savedMasks(wrapper)).toEqual([]);
      expect(wrapper.find('[data-testid="retouch-mask-editor"]').exists()).toBe(false);
    });

    it("offers no mask control until the photo has loaded", async () => {
      vi.mocked(loadGrantedImage).mockReturnValue(new Promise(() => undefined));
      const agentMask = { name: "sky", shape: { kind: "linear" as const, x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 }, adjustments: { exposure: -0.5 } };
      const wrapper = mount(View, {
        props: {
          selectedResult: { ...resultWith(), data: { imagePath: "/p/a.jpg", adjustments: agentAdjustments, geometry: agentGeometry, masks: [agentMask] } },
          sendTextMessage: vi.fn(() => true),
        },
      });
      await settle();
      ["retouch-mask-add-linear", "retouch-mask-add-radial", "retouch-mask-0"].forEach((id) => {
        expect(wrapper.get(`[data-testid="${id}"]`).attributes("disabled")).toBeDefined();
      });
      await wrapper.get('[data-testid="retouch-mask-0"]').trigger("click");
      expect(wrapper.find('[data-testid="retouch-mask-editor"]').exists()).toBe(false);
    });

    it("ends a handle drag when another mask is chosen, so the drag never moves that one", async () => {
      Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 200, height: 100 }));
      const { wrapper } = mountCard();
      await settle();
      await wrapper.get('[data-testid="retouch-mask-add-linear"]').trigger("click");
      await wrapper.get('[data-testid="retouch-mask-add-linear"]').trigger("click");
      await wrapper.get('[data-testid="retouch-mask-0"]').trigger("click");
      const end = wrapper.get('[data-testid="retouch-mask-handle-end"]');
      await end.trigger("pointerdown", { clientX: 10, clientY: 10, pointerId: 1 });
      await end.trigger("pointermove", { clientX: 10, clientY: 30, pointerId: 1 });
      await wrapper.get('[data-testid="retouch-mask-1"]').trigger("click");
      await wrapper.get('[data-testid="retouch-mask-handle-end"]').trigger("pointermove", { clientX: 10, clientY: 90, pointerId: 1 });
      // The first mask keeps the 0.2 it was dragged (kept as the drag ended); the second is untouched.
      const added = newMask("linear", []);
      expect(savedMasks(wrapper)).toEqual([
        { ...added, shape: { kind: "linear", x1: 0.5, y1: 0, x2: 0.5, y2: 0.7 } },
        { ...added, name: "gradient 2" },
      ]);
      vi.restoreAllMocks();
    });

    it("paints a brush mask on the photo instead of dragging handles, erases with the same brush, and keeps it", async () => {
      Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 100, height: 100 }));
      const { wrapper } = mountCard();
      await settle();
      await wrapper.get('[data-testid="retouch-mask-add-brush"]').trigger("click");
      expect(wrapper.find('[data-testid="retouch-mask-handles"]').exists()).toBe(false);
      const surface = wrapper.get('[data-testid="retouch-brush-canvas"]');
      const paintedAt = async (x: number) => {
        await surface.trigger("pointerdown", { clientX: x, clientY: 50, pointerId: 1 });
        await surface.trigger("pointerup", { pointerId: 1 });
        const shape = normalizeMasks(savedMasks(wrapper))[0]?.shape;
        const map = shape?.kind === "brush" ? brushAlpha(shape) : null;
        return map ? alphaWeigher(map)(x / 100, 0.5) : Number.NaN;
      };
      expect(await paintedAt(30)).toBe(1);
      await slide(wrapper, "retouch-brush-size", 20);
      await wrapper.get('[data-testid="retouch-brush-erase"]').trigger("click");
      expect(wrapper.get('[data-testid="retouch-brush-erase"]').attributes("aria-pressed")).toBe("true");
      expect(await paintedAt(30)).toBe(0);
      await settle();
      expect(lastPaint()?.[6]).toMatchObject([{ name: "brush 1", shape: { kind: "brush" } }]);
      vi.restoreAllMocks();
    });

    it("shapes a new brush's grid to the photo", async () => {
      vi.mocked(previewPixels).mockReturnValue({ width: 4, height: 2, data: new Uint8ClampedArray(4 * 2 * 4), colorSpace: "srgb" });
      const { wrapper } = mountCard();
      await settle();
      await wrapper.get('[data-testid="retouch-mask-add-brush"]').trigger("click");
      expect(normalizeMasks(savedMasks(wrapper))[0]?.shape).toMatchObject({ kind: "brush", columns: BRUSH_LONG_SIDE, rows: BRUSH_LONG_SIDE / 2 });
    });

    it("hides the brush while the crop is edited or the original shows", async () => {
      const { wrapper } = mountCard();
      await settle();
      await wrapper.get('[data-testid="retouch-mask-add-brush"]').trigger("click");
      expect(wrapper.find('[data-testid="retouch-brush-canvas"]').exists()).toBe(true);
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      expect(wrapper.find('[data-testid="retouch-brush-canvas"]').exists()).toBe(false);
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      await compare(wrapper).trigger("click");
      expect(wrapper.find('[data-testid="retouch-brush-canvas"]').exists()).toBe(false);
    });

    it("stops adding at the limit", async () => {
      const { wrapper } = mountCard();
      await settle();
      const add = wrapper.get('[data-testid="retouch-mask-add-linear"]');
      await Array.from({ length: MAX_MASKS }).reduce<Promise<void>>(async (previous) => {
        await previous;
        await add.trigger("click");
      }, Promise.resolve());
      expect(add.attributes("disabled")).toBeDefined();
      expect(savedMasks(wrapper)).toHaveLength(MAX_MASKS);
    });

    it("shows the selected mask's handles, not while the crop is edited or the original shows, and drags its shape", async () => {
      const { wrapper } = mountCard();
      await settle();
      await wrapper.get('[data-testid="retouch-mask-add-linear"]').trigger("click");
      expect(wrapper.find('[data-testid="retouch-mask-handles"]').exists()).toBe(true);
      await wrapper.get('[data-testid="retouch-mask-handle-end"]').trigger("keydown", { key: "ArrowDown" });
      expect(savedMasks(wrapper)).toMatchObject([{ shape: { y2: 0.51 } }]);
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      expect(wrapper.find('[data-testid="retouch-mask-handles"]').exists()).toBe(false);
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      await compare(wrapper).trigger("click");
      expect(wrapper.find('[data-testid="retouch-mask-handles"]').exists()).toBe(false);
      await compare(wrapper).trigger("click");
      await wrapper.get('[data-testid="retouch-mask-0"]').trigger("click");
      expect(wrapper.find('[data-testid="retouch-mask-handles"]').exists()).toBe(false);
    });

    it("shows only the selected mask in the overlay, and all of them when none is selected", async () => {
      const { wrapper } = mountCard();
      await settle();
      await wrapper.get('[data-testid="retouch-mask-add-linear"]').trigger("click");
      await wrapper.get('[data-testid="retouch-mask-add-radial"]').trigger("click");
      await wrapper.get('[data-testid="retouch-show-masks"]').trigger("click");
      await settle();
      expect(vi.mocked(paintMaskOverlay).mock.calls.at(-1)?.[3]).toEqual([newMask("radial", [])]);
      await wrapper.get('[data-testid="retouch-mask-1"]').trigger("click");
      await settle();
      expect(vi.mocked(paintMaskOverlay).mock.calls.at(-1)?.[3]).toHaveLength(2);
    });

    it("goes back to the agent's masks, with none selected", async () => {
      const agentMask = { name: "sky", shape: { kind: "linear" as const, x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 }, adjustments: { exposure: -0.5 } };
      const wrapper = mount(View, {
        props: {
          selectedResult: { ...resultWith(), data: { imagePath: "/p/a.jpg", adjustments: agentAdjustments, geometry: agentGeometry, masks: [agentMask] } },
          sendTextMessage: vi.fn(() => true),
        },
      });
      await settle();
      await wrapper.get('[data-testid="retouch-mask-0"]').trigger("click");
      await slide(wrapper, "retouch-mask-exposure", 2);
      await wrapper
        .findAll("button")
        .find((button) => button.text().includes("Back to the agent"))
        ?.trigger("click");
      expect(savedMasks(wrapper)).toEqual([agentMask]);
      expect(wrapper.find('[data-testid="retouch-mask-editor"]').exists()).toBe(false);
    });
  });
});
