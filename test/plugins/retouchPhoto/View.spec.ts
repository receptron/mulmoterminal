import { describe, it, expect, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { NEUTRAL_GEOMETRY } from "../../../plugins/retouchPhoto/geometry";
import { FULL_FRAME, turnCrop } from "../../../plugins/retouchPhoto/crop";
import { handBackText } from "../../../plugins/retouchPhoto/retouchData";
import { loadGrantedImage, paintPreview, previewPixels } from "../../../plugins/retouchPhoto/canvasRender";
import View from "../../../plugins/retouchPhoto/View.vue";

vi.mock("../../../plugins/retouchPhoto/canvasRender", () => ({
  loadGrantedImage: vi.fn(),
  previewPixels: vi.fn(),
  paintPreview: vi.fn(),
  saveFullResolution: vi.fn(),
}));

const PREVIEW_EDGE_PX = 2;
const fakePixels = {
  width: PREVIEW_EDGE_PX,
  height: PREVIEW_EDGE_PX,
  data: new Uint8ClampedArray(PREVIEW_EDGE_PX * PREVIEW_EDGE_PX * 4),
  colorSpace: "srgb" as const,
};

const agentAdjustments = { ...NEUTRAL_ADJUSTMENTS, exposure: 0.5, contrast: 10 };
const agentGeometry = { ...NEUTRAL_GEOMETRY, straighten: 2 };

function resultWith(viewState?: Record<string, unknown>): ToolResultComplete {
  return {
    toolName: "retouchPhoto",
    uuid: "u1",
    message: "",
    data: { imagePath: "/p/a.jpg", adjustments: agentAdjustments, geometry: agentGeometry },
    ...(viewState ? { viewState } : {}),
  };
}

function mountCard(viewState?: Record<string, unknown>) {
  const sendTextMessage = vi.fn(() => true);
  const wrapper = mount(View, { props: { selectedResult: resultWith(viewState), sendTextMessage } });
  return { wrapper, sendTextMessage };
}

const compare = (wrapper: ReturnType<typeof mountCard>["wrapper"]) => wrapper.get('[data-testid="retouch-compare"]');
/** Past the photo load, the watcher, and the animation frame it schedules. */
async function settle(): Promise<void> {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushPromises();
}

const lastPaint = () => vi.mocked(paintPreview).mock.lastCall;

beforeEach(() => {
  vi.mocked(loadGrantedImage).mockReset().mockResolvedValue(document.createElement("img"));
  vi.mocked(previewPixels).mockReset().mockReturnValue(fakePixels);
  vi.mocked(paintPreview).mockReset();
  // Asynchronous like the browser's: the card records the frame id before the callback runs.
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => Number(setTimeout(() => callback(0), 0)));
});

describe("the retouchPhoto card", () => {
  it("loads the photo it was given and paints it with the agent's values", async () => {
    mountCard();
    await settle();
    expect(loadGrantedImage).toHaveBeenCalledWith("/p/a.jpg");
    expect(lastPaint()?.[2]).toEqual(agentAdjustments);
    expect(lastPaint()?.[3]).toEqual(agentGeometry);
    expect(lastPaint()?.[4]).toBe(false);
  });

  it("starts from the user's own values when the card has them", async () => {
    mountCard({ adjustments: { saturation: 40 } });
    await settle();
    expect(lastPaint()?.[2]).toEqual({ ...NEUTRAL_ADJUSTMENTS, saturation: 40 });
  });

  it("toggles the original with a plain button click, which the keyboard also produces", async () => {
    const { wrapper } = mountCard();
    await settle();
    const button = compare(wrapper);
    expect(button.element.tagName).toBe("BUTTON");
    expect(button.attributes("aria-pressed")).toBe("false");
    await button.trigger("click");
    await settle();
    expect(button.attributes("aria-pressed")).toBe("true");
    expect(lastPaint()?.[4]).toBe(true);
    await button.trigger("click");
    await settle();
    expect(button.attributes("aria-pressed")).toBe("false");
    expect(lastPaint()?.[4]).toBe(false);
  });

  it("keeps the controls that need the photo disabled until it has loaded", async () => {
    vi.mocked(loadGrantedImage).mockReturnValue(new Promise(() => undefined));
    const { wrapper } = mountCard();
    await settle();
    expect(compare(wrapper).attributes("disabled")).toBeDefined();
    expect(wrapper.get("#retouch-exposure").attributes("disabled")).toBeDefined();
  });

  it("says so when the photo cannot be loaded", async () => {
    vi.mocked(loadGrantedImage).mockRejectedValue(new Error("file grant missing for /p/a.jpg"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { wrapper } = mountCard();
    await settle();
    expect(wrapper.text()).toContain("Could not load /p/a.jpg.");
  });

  it("lists the sliders under Light, Colour and Orientation headings, light ones first", async () => {
    const { wrapper } = mountCard();
    await settle();
    expect(["light", "colour", "geometry"].map((group) => wrapper.get(`[data-testid="retouch-group-${group}"]`).text())).toEqual([
      "Light",
      "Colour",
      "Orientation",
    ]);
    const ids = wrapper.findAll('input[type="range"]').map((slider) => slider.attributes("id"));
    expect(ids).toEqual(ADJUSTMENT_SPECS.map((spec) => `retouch-${spec.name}`).concat("retouch-straighten"));
    expect(ids.indexOf("retouch-brightness")).toBeLessThan(ids.indexOf("retouch-saturation"));
  });

  it("keeps a slider change in the card's viewState", async () => {
    const { wrapper } = mountCard();
    await settle();
    const slider = wrapper.get("#retouch-exposure");
    await slider.setValue("-1");
    await slider.trigger("change");
    expect(wrapper.emitted("updateResult")?.at(-1)).toEqual([{ viewState: { adjustments: { ...agentAdjustments, exposure: -1 }, geometry: agentGeometry } }]);
  });

  it("straightens from its slider, keeps it in viewState, and shows the level grid only while that slider has focus", async () => {
    const { wrapper } = mountCard();
    await settle();
    const slider = wrapper.get("#retouch-straighten");
    expect(wrapper.find('[data-testid="retouch-grid"]').exists()).toBe(false);
    await slider.trigger("focus");
    expect(wrapper.find('[data-testid="retouch-grid"]').exists()).toBe(true);
    await slider.setValue("-3.5");
    await slider.trigger("change");
    await settle();
    expect(lastPaint()?.[3]).toEqual({ ...agentGeometry, straighten: -3.5 });
    expect(wrapper.text()).toContain("-3.5°");
    expect(wrapper.emitted("updateResult")?.at(-1)).toEqual([
      { viewState: { adjustments: agentAdjustments, geometry: { ...agentGeometry, straighten: -3.5 } } },
    ]);
    await slider.trigger("blur");
    expect(wrapper.find('[data-testid="retouch-grid"]').exists()).toBe(false);
  });

  it("turns a quarter at a time either way and flips both ways, keeping each change at once", async () => {
    const { wrapper } = mountCard();
    await settle();
    const button = (name: string) => wrapper.get(`[data-testid="retouch-${name}"]`);
    const lastSaved = () => wrapper.emitted("updateResult")?.at(-1);
    await button("rotate-right").trigger("click");
    expect(lastSaved()).toEqual([{ viewState: { adjustments: agentAdjustments, geometry: { ...agentGeometry, rotate: 90 } } }]);
    await button("rotate-left").trigger("click");
    await button("rotate-left").trigger("click");
    expect(lastSaved()).toEqual([{ viewState: { adjustments: agentAdjustments, geometry: { ...agentGeometry, rotate: 270 } } }]);
    expect(button("flip-horizontal").attributes("aria-pressed")).toBe("false");
    await button("flip-horizontal").trigger("click");
    await button("flip-vertical").trigger("click");
    expect(button("flip-horizontal").attributes("aria-pressed")).toBe("true");
    expect(button("flip-vertical").attributes("aria-pressed")).toBe("true");
    await settle();
    expect(lastPaint()?.[3]).toEqual({ ...agentGeometry, rotate: 270, flipHorizontal: true, flipVertical: true });
    await button("flip-horizontal").trigger("click");
    expect(lastSaved()).toEqual([
      { viewState: { adjustments: agentAdjustments, geometry: { ...agentGeometry, rotate: 270, flipHorizontal: false, flipVertical: true } } },
    ]);
  });

  it("turns and straightens in the direction seen on screen while a single flip mirrors the picture", async () => {
    const { wrapper } = mountCard({ geometry: { ...agentGeometry, flipHorizontal: true } });
    await settle();
    expect(wrapper.text()).toContain("-2.0°");
    await wrapper.get('[data-testid="retouch-rotate-right"]').trigger("click");
    const slider = wrapper.get("#retouch-straighten");
    await slider.setValue("4");
    await slider.trigger("change");
    expect(wrapper.emitted("updateResult")?.at(-1)).toEqual([
      { viewState: { adjustments: agentAdjustments, geometry: { ...agentGeometry, flipHorizontal: true, rotate: 270, straighten: -4 } } },
    ]);
    expect(wrapper.text()).toContain("4.0°");
  });

  it("hides every icon's ligature text from assistive technology", () => {
    const { wrapper } = mountCard();
    const icons = wrapper.findAll(".material-symbols-outlined");
    expect(icons.length).toBeGreaterThan(0);
    icons.forEach((icon) => expect(icon.attributes("aria-hidden"), icon.text()).toBe("true"));
  });

  describe("cropping", () => {
    const agentCrop = { x: 0.1, y: 0.2, width: 0.5, height: 0.5 };
    const cropCard = () => mountCard({ geometry: { ...agentGeometry, crop: agentCrop } });
    const savedGeometry = (wrapper: ReturnType<typeof mountCard>["wrapper"]) => {
      const [update] = wrapper.emitted("updateResult")?.at(-1) ?? [];
      return update && typeof update === "object" && "viewState" in update ? update.viewState?.geometry : undefined;
    };

    it("shows the whole frame with the crop box over it while editing, and the cut photo after", async () => {
      const { wrapper } = cropCard();
      await settle();
      expect(lastPaint()?.[3]).toEqual({ ...agentGeometry, crop: agentCrop });
      const toggle = wrapper.get('[data-testid="retouch-crop"]');
      await toggle.trigger("click");
      await settle();
      expect(toggle.attributes("aria-pressed")).toBe("true");
      expect(lastPaint()?.[3]).toEqual({ ...agentGeometry, crop: FULL_FRAME });
      expect(wrapper.find('[data-testid="retouch-crop-box"]').attributes("style")).toContain("left: 10%");
      await toggle.trigger("click");
      await settle();
      expect(wrapper.find('[data-testid="retouch-crop-box"]').exists()).toBe(false);
      expect(lastPaint()?.[3]).toEqual({ ...agentGeometry, crop: agentCrop });
    });

    it.each([
      ["switching Crop off", "retouch-crop"],
      ["showing the original", "retouch-compare"],
    ])("keeps a crop dragged so far when %s removes the box mid-drag", async (_label, testId) => {
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 100, height: 100 }));
      Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
      const { wrapper } = cropCard();
      await settle();
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      const box = wrapper.get('[data-testid="retouch-crop-box"]');
      await box.trigger("pointerdown", { clientX: 0, clientY: 0, pointerId: 1 });
      await box.trigger("pointermove", { clientX: 10, clientY: 0, pointerId: 1 });
      await wrapper.get(`[data-testid="${testId}"]`).trigger("click");
      expect(wrapper.find('[data-testid="retouch-crop-box"]').exists()).toBe(false);
      expect(savedGeometry(wrapper)).toEqual({ ...agentGeometry, crop: { ...agentCrop, x: agentCrop.x + 0.1 } });
      vi.restoreAllMocks();
    });

    it("moves the crop from the keyboard and keeps it", async () => {
      const { wrapper } = cropCard();
      await settle();
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      await wrapper.get('[data-testid="retouch-crop-box"]').trigger("keydown", { key: "ArrowRight" });
      expect(savedGeometry(wrapper)).toEqual({ ...agentGeometry, crop: { ...agentCrop, x: 0.11 } });
    });

    it("fits the largest centred crop of a chosen ratio and keeps it, and resets to the whole frame", async () => {
      const { wrapper } = cropCard();
      await settle();
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      await wrapper.get("#retouch-crop-aspect").setValue("16:9");
      expect(savedGeometry(wrapper)).toEqual({ ...agentGeometry, crop: { x: 0, y: (1 - 9 / 16) / 2, width: 1, height: 9 / 16 } });
      await wrapper.get('[data-testid="retouch-crop-reset"]').trigger("click");
      expect(savedGeometry(wrapper)).toEqual({ ...agentGeometry, crop: FULL_FRAME });
      expect(wrapper.get<HTMLSelectElement>("#retouch-crop-aspect").element.value).toBe("free");
    });

    it("turns and mirrors the crop with the photo, so it keeps the same part", async () => {
      const { wrapper } = cropCard();
      await settle();
      await wrapper.get('[data-testid="retouch-rotate-right"]').trigger("click");
      expect(savedGeometry(wrapper)).toEqual({ ...agentGeometry, rotate: 90, crop: turnCrop(agentCrop, 1) });
      await wrapper.get('[data-testid="retouch-flip-horizontal"]').trigger("click");
      const turned = turnCrop(agentCrop, 1);
      expect(savedGeometry(wrapper)).toEqual({ ...agentGeometry, rotate: 90, flipHorizontal: true, crop: { ...turned, x: 1 - turned.x - turned.width } });
    });

    it("swaps a wide ratio for the tall one when the photo turns a quarter", async () => {
      const { wrapper } = cropCard();
      await settle();
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      await wrapper.get("#retouch-crop-aspect").setValue("16:9");
      await wrapper.get('[data-testid="retouch-rotate-left"]').trigger("click");
      expect(wrapper.get<HTMLSelectElement>("#retouch-crop-aspect").element.value).toBe("9:16");
      await wrapper.get("#retouch-crop-aspect").setValue("4:5");
      await wrapper.get('[data-testid="retouch-rotate-left"]').trigger("click");
      expect(wrapper.get<HTMLSelectElement>("#retouch-crop-aspect").element.value).toBe("free");
    });
  });

  it("keeps the orientation buttons disabled until the photo has loaded", async () => {
    vi.mocked(loadGrantedImage).mockReturnValue(new Promise(() => undefined));
    const { wrapper } = mountCard();
    await settle();
    ["rotate-left", "rotate-right", "flip-horizontal", "flip-vertical", "crop"].forEach((name) => {
      expect(wrapper.get(`[data-testid="retouch-${name}"]`).attributes("disabled"), name).toBeDefined();
    });
  });

  it("starts from the user's own straightening when the card has it", async () => {
    mountCard({ geometry: { straighten: -10 } });
    await settle();
    expect(lastPaint()?.[3]).toEqual({ ...NEUTRAL_GEOMETRY, straighten: -10 });
  });

  it("sends the current values to the agent and puts the agent's back on reset", async () => {
    const { wrapper, sendTextMessage } = mountCard();
    await settle();
    const slider = wrapper.get("#retouch-exposure");
    await slider.setValue("1");
    await wrapper.get("#retouch-straighten").setValue("4");
    await wrapper.get('[data-testid="retouch-rotate-right"]').trigger("click");
    await wrapper
      .findAll("button")
      .find((button) => button.text().includes("Send these values"))
      ?.trigger("click");
    expect(sendTextMessage).toHaveBeenCalledWith(
      handBackText("/p/a.jpg", { ...agentAdjustments, exposure: 1 }, { ...agentGeometry, straighten: 4, rotate: 90 }),
    );
    expect(wrapper.text()).toContain("Sent");
    await wrapper
      .findAll("button")
      .find((button) => button.text().includes("Back to the agent"))
      ?.trigger("click");
    await settle();
    expect(lastPaint()?.[2]).toEqual(agentAdjustments);
    expect(lastPaint()?.[3]).toEqual(agentGeometry);
    expect(wrapper.text()).toContain("Send these values");
    expect(wrapper.text()).not.toContain("Sent");
  });

  it("draws nothing for data that is not a retouch card", () => {
    const wrapper = mount(View, {
      props: { selectedResult: { toolName: "retouchPhoto", uuid: "u2", message: "", data: { nope: 1 } }, sendTextMessage: vi.fn(() => true) },
    });
    expect(wrapper.text()).toBe("");
    expect(loadGrantedImage).not.toHaveBeenCalled();
  });
});
