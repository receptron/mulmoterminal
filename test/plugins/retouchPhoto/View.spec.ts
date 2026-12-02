import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { ADJUSTMENT_SPECS, NEUTRAL_ADJUSTMENTS } from "../../../plugins/retouchPhoto/adjustments";
import { NEUTRAL_GEOMETRY } from "../../../plugins/retouchPhoto/geometry";
import { FILTER_NAMES } from "../../../plugins/retouchPhoto/filters";
import { FULL_FRAME, turnCrop } from "../../../plugins/retouchPhoto/crop";
import { autoRequestText, handBackText } from "../../../plugins/retouchPhoto/retouchData";
import { photoStats } from "../../../plugins/retouchPhoto/photoStats";
import { loadGrantedImage, paintMaskOverlay, paintPreview, previewPixels, saveFullResolution } from "../../../plugins/retouchPhoto/canvasRender";
import { masksInWholeFrame } from "../../../plugins/retouchPhoto/masks";
import View from "../../../plugins/retouchPhoto/View.vue";
import { agentAdjustments, agentGeometry, compare, fakePixels, lastPaint, mountCard, resetCardMocks, resultWith, settle } from "./viewHarness";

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

  it("lists the sliders under Light, Colour, Detail, Effects and Orientation headings, light ones first", async () => {
    const { wrapper } = mountCard();
    await settle();
    expect(["light", "colour", "detail", "effects", "geometry"].map((group) => wrapper.get(`[data-testid="retouch-group-${group}"]`).text())).toEqual([
      "Light",
      "Colour",
      "Detail",
      "Effects",
      "Orientation",
    ]);
    const ids = wrapper.findAll('input[type="range"]').map((slider) => slider.attributes("id"));
    expect(ids).toEqual(
      ADJUSTMENT_SPECS.map((spec) => `retouch-${spec.name}`).concat("retouch-straighten", "retouch-perspectiveVertical", "retouch-perspectiveHorizontal"),
    );
    expect(ids.indexOf("retouch-brightness")).toBeLessThan(ids.indexOf("retouch-saturation"));
  });

  it("starts short: Light and Colour open, the other groups folded under their headings, and the photo stuck to the top", async () => {
    const { wrapper } = mountCard();
    await settle();
    const open = ["light", "colour", "detail", "effects", "geometry"].map(
      (group) => wrapper.get(`[data-testid="retouch-fold-${group}"]`).attributes("open") !== undefined,
    );
    expect(open).toEqual([true, true, false, false, false]);
    // A folded group keeps its sliders, so their values and the agent's still apply.
    expect(wrapper.find('[data-testid="retouch-fold-effects"] #retouch-vignette').exists()).toBe(true);
    const valueIn = (group: string, id: string) => wrapper.get(`[data-testid="retouch-fold-${group}"] #retouch-${id}`).element;
    expect(valueIn("light", "exposure")).toHaveProperty("value", String(agentAdjustments.exposure));
    expect(valueIn("light", "contrast")).toHaveProperty("value", String(agentAdjustments.contrast));
    // Orientation starts folded and still shows the agent's straightening.
    expect(valueIn("geometry", "straighten")).toHaveProperty("value", String(agentGeometry.straighten));
    // Stuck to the top while the card is narrow enough to stack the panel under it (editorKit/kit.css, `.ek-stage`).
    expect(wrapper.get('[data-testid="retouch-stage"]').classes()).toContain("ek-stage");
  });

  it("keeps a group the user opened or closed that way while sliders move and the card redraws", async () => {
    const { wrapper } = mountCard();
    await settle();
    const fold = (group: string) => wrapper.get(`[data-testid="retouch-fold-${group}"]`).element;
    const effects = fold("effects");
    const light = fold("light");
    if (!(effects instanceof HTMLDetailsElement) || !(light instanceof HTMLDetailsElement)) throw new Error("not a details element");
    effects.open = true;
    light.open = false;
    await wrapper.get("#retouch-vignette").setValue("-40");
    await wrapper.get("#retouch-saturation").setValue("20");
    await settle();
    expect([effects.open, light.open]).toEqual([true, false]);
  });

  it("draws the tilt-shift band while one of its sliders has focus, and not for other sliders", async () => {
    const { wrapper } = mountCard();
    await settle();
    const guide = () => wrapper.find('[data-testid="retouch-tilt-shift-guide"]');
    await wrapper.get("#retouch-exposure").trigger("focus");
    expect(guide().exists()).toBe(false);
    await wrapper.get("#retouch-tiltShiftAngle").trigger("focus");
    expect(guide().exists()).toBe(true);
    await wrapper.get("#retouch-tiltShiftAngle").setValue("30");
    expect(guide().get("div").attributes("style")).toContain("rotate(30deg)");
    await wrapper.get("#retouch-tiltShiftAngle").trigger("blur");
    expect(guide().exists()).toBe(false);
  });

  it("keeps a slider change in the card's viewState", async () => {
    const { wrapper } = mountCard();
    await settle();
    const slider = wrapper.get("#retouch-exposure");
    await slider.setValue("-1");
    await slider.trigger("change");
    expect(wrapper.emitted("updateResult")?.at(-1)).toEqual([
      { viewState: { adjustments: { ...agentAdjustments, exposure: -1 }, geometry: agentGeometry, filter: null, masks: [] } },
    ]);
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
      { viewState: { adjustments: agentAdjustments, geometry: { ...agentGeometry, straighten: -3.5 }, filter: null, masks: [] } },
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
    expect(lastSaved()).toEqual([{ viewState: { adjustments: agentAdjustments, geometry: { ...agentGeometry, rotate: 90 }, filter: null, masks: [] } }]);
    await button("rotate-left").trigger("click");
    await button("rotate-left").trigger("click");
    expect(lastSaved()).toEqual([{ viewState: { adjustments: agentAdjustments, geometry: { ...agentGeometry, rotate: 270 }, filter: null, masks: [] } }]);
    expect(button("flip-horizontal").attributes("aria-pressed")).toBe("false");
    await button("flip-horizontal").trigger("click");
    await button("flip-vertical").trigger("click");
    expect(button("flip-horizontal").attributes("aria-pressed")).toBe("true");
    expect(button("flip-vertical").attributes("aria-pressed")).toBe("true");
    await settle();
    expect(lastPaint()?.[3]).toEqual({ ...agentGeometry, rotate: 270, flipHorizontal: true, flipVertical: true });
    await button("flip-horizontal").trigger("click");
    expect(lastSaved()).toEqual([
      {
        viewState: {
          adjustments: agentAdjustments,
          geometry: { ...agentGeometry, rotate: 270, flipHorizontal: false, flipVertical: true },
          filter: null,
          masks: [],
        },
      },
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
      {
        viewState: {
          adjustments: agentAdjustments,
          geometry: { ...agentGeometry, flipHorizontal: true, rotate: 270, straighten: -4 },
          filter: null,
          masks: [],
        },
      },
    ]);
    expect(wrapper.text()).toContain("4.0°");
  });

  it("hides every icon's ligature text from assistive technology", () => {
    const { wrapper } = mountCard();
    const icons = wrapper.findAll(".material-symbols-outlined");
    expect(icons.length).toBeGreaterThan(0);
    icons.forEach((icon) => expect(icon.attributes("aria-hidden"), icon.text()).toBe("true"));
  });

  // The panel's tabs show one group of controls at a time; the others stay mounted, so no value is lost by switching.
  it("opens on Adjust, switches tabs, and keeps every tab's controls mounted", async () => {
    const { wrapper } = mountCard();
    await settle();
    const tab = (name: string) => wrapper.get(`[data-testid="retouch-tab-${name}"]`);
    expect(["adjust", "filters", "geometry", "masks"].map((name) => tab(name).attributes("aria-selected"))).toEqual(["true", "false", "false", "false"]);
    const panelOf = (testid: string) => wrapper.get(testid).element.closest('[role="tabpanel"]');
    expect(panelOf('[data-testid="retouch-filter-warm"]')?.getAttribute("style")).toContain("display: none");
    await tab("filters").trigger("click");
    expect(tab("filters").attributes("aria-selected")).toBe("true");
    expect(panelOf('[data-testid="retouch-filter-warm"]')?.getAttribute("style") ?? "").not.toContain("display: none");
    expect(wrapper.find("#retouch-exposure").exists()).toBe(true);
    expect(wrapper.find('[data-testid="retouch-masks"]').exists()).toBe(true);
  });

  it("ties each tab to its panel, and moves between tabs with the arrow keys", async () => {
    const { wrapper } = mountCard();
    await settle();
    const tab = (name: string) => wrapper.get(`[data-testid="retouch-tab-${name}"]`);
    const panel = wrapper.get(`#${tab("filters").attributes("aria-controls")}`);
    expect(panel.attributes("role")).toBe("tabpanel");
    expect(panel.attributes("aria-labelledby")).toBe(tab("filters").attributes("id"));
    expect(["adjust", "filters"].map((name) => tab(name).attributes("tabindex"))).toEqual(["0", "-1"]);
    await tab("adjust").trigger("keydown", { key: "ArrowRight" });
    expect(tab("filters").attributes("aria-selected")).toBe("true");
    await tab("filters").trigger("keydown", { key: "End" });
    expect(tab("masks").attributes("aria-selected")).toBe("true");
  });

  it("names the photo by its file, with the whole path as the tooltip", async () => {
    const { wrapper } = mountCard();
    await settle();
    const title = wrapper.get(".ek-title");
    expect(title.attributes("title")).toBe("/p/a.jpg");
    expect(title.text()).toContain("a.jpg");
    expect(title.text()).not.toContain("/p/");
  });

  describe("filters", () => {
    const savedFilter = (wrapper: ReturnType<typeof mountCard>["wrapper"]) => {
      const [update] = wrapper.emitted("updateResult")?.at(-1) ?? [];
      return update && typeof update === "object" && "viewState" in update ? update.viewState?.filter : "nothing saved";
    };
    const thumbnailPaints = () => vi.mocked(paintPreview).mock.calls.filter(([target]) => target.hasAttribute("data-retouch-thumbnail"));

    it("draws a thumbnail of the photo in every look, and none for no filter", async () => {
      const { wrapper } = mountCard();
      await settle();
      expect(wrapper.findAll('[data-testid^="retouch-filter-"]').map((button) => button.attributes("data-testid"))).toEqual(
        ["none", ...FILTER_NAMES].map((name) => `retouch-filter-${name}`),
      );
      const looks = thumbnailPaints().map(([, , tone]) => tone.filter?.name ?? "none");
      expect(new Set(looks)).toEqual(new Set(["none", ...FILTER_NAMES]));
      thumbnailPaints().forEach(([, , tone]) => expect(tone.adjustments).toEqual(agentAdjustments));
    });

    it("lays a chosen look over the picture at full strength, keeps it, lets its strength change, and starts the next look at full strength", async () => {
      const { wrapper } = mountCard();
      await settle();
      const warm = wrapper.get('[data-testid="retouch-filter-warm"]');
      await warm.trigger("click");
      await settle();
      expect(warm.attributes("aria-pressed")).toBe("true");
      expect(lastPaint()?.[5]).toEqual({ name: "warm", intensity: 100 });
      expect(lastPaint()?.[2]).toEqual(agentAdjustments);
      expect(savedFilter(wrapper)).toEqual({ name: "warm", intensity: 100 });
      const strength = wrapper.get("#retouch-filter-intensity");
      await strength.setValue("35");
      await strength.trigger("change");
      expect(savedFilter(wrapper)).toEqual({ name: "warm", intensity: 35 });
      await strength.setValue("0");
      await strength.trigger("change");
      await wrapper.get('[data-testid="retouch-filter-film"]').trigger("click");
      expect(savedFilter(wrapper)).toEqual({ name: "film", intensity: 100 });
      await wrapper.get('[data-testid="retouch-filter-none"]').trigger("click");
      expect(savedFilter(wrapper)).toBeNull();
      expect(wrapper.find("#retouch-filter-intensity").exists()).toBe(false);
    });

    it("starts from the agent's look, lets the user's 'none' win over it, and puts it back on reset", async () => {
      const withAgentFilter = (viewState?: Record<string, unknown>) =>
        mount(View, {
          props: {
            selectedResult: {
              ...resultWith(viewState),
              data: { imagePath: "/p/a.jpg", adjustments: agentAdjustments, geometry: agentGeometry, filter: { name: "film", intensity: 60 } },
            },
            sendTextMessage: vi.fn(() => true),
          },
        });
      const agents = withAgentFilter();
      await settle();
      expect(lastPaint()?.[5]).toEqual({ name: "film", intensity: 60 });
      agents.unmount();
      const users = withAgentFilter({ filter: null });
      await settle();
      expect(lastPaint()?.[5]).toBeNull();
      await users
        .findAll("button")
        .find((button) => button.text().includes("Back to the agent"))
        ?.trigger("click");
      await settle();
      expect(lastPaint()?.[5]).toEqual({ name: "film", intensity: 60 });
    });

    it("hands the look back to the agent with the values", async () => {
      const { wrapper, sendTextMessage } = mountCard();
      await settle();
      await wrapper.get('[data-testid="retouch-filter-cool"]').trigger("click");
      await wrapper
        .findAll("button")
        .find((button) => button.text().includes("Send these values"))
        ?.trigger("click");
      expect(sendTextMessage).toHaveBeenCalledWith(handBackText("/p/a.jpg", agentAdjustments, agentGeometry, { name: "cool", intensity: 100 }));
    });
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

  it("turns the perspective with the photo, so it keeps correcting the same edges", async () => {
    const { wrapper } = mountCard({ geometry: { ...agentGeometry, perspectiveVertical: 40, perspectiveHorizontal: -10 } });
    await settle();
    await wrapper.get('[data-testid="retouch-rotate-right"]').trigger("click");
    await settle();
    expect(lastPaint()?.[3]).toMatchObject({ rotate: 90, perspectiveVertical: -10, perspectiveHorizontal: -40 });
    await wrapper.get('[data-testid="retouch-flip-horizontal"]').trigger("click");
    await wrapper.get('[data-testid="retouch-rotate-right"]').trigger("click");
    await settle();
    // Under a single flip "right" on screen is a stored turn the other way, and the perspective follows the stored turn.
    expect(lastPaint()?.[3]).toMatchObject({ rotate: 0, perspectiveVertical: 40, perspectiveHorizontal: -10 });
  });

  it.each(["perspectiveVertical", "perspectiveHorizontal"])("shows the level grid while the %s slider has focus, to line edges up against", async (name) => {
    const { wrapper } = mountCard();
    await settle();
    await wrapper.get(`#retouch-${name}`).trigger("focus");
    expect(wrapper.find('[data-testid="retouch-grid"]').exists()).toBe(true);
    await wrapper.get(`#retouch-${name}`).trigger("blur");
    expect(wrapper.find('[data-testid="retouch-grid"]').exists()).toBe(false);
  });

  it("shows each perspective slider in the on-screen direction under the flip across its axis", async () => {
    const { wrapper } = mountCard({ geometry: { ...agentGeometry, perspectiveVertical: 30, perspectiveHorizontal: 20, flipHorizontal: true } });
    await settle();
    expect(wrapper.get<HTMLInputElement>("#retouch-perspectiveVertical").element.value).toBe("30");
    expect(wrapper.get<HTMLInputElement>("#retouch-perspectiveHorizontal").element.value).toBe("-20");
    const horizontal = wrapper.get("#retouch-perspectiveHorizontal");
    await horizontal.setValue("50");
    await horizontal.trigger("change");
    await settle();
    expect(lastPaint()?.[3]).toMatchObject({ perspectiveHorizontal: -50 });
  });

  it("asks the agent for auto values with what it measured on the untouched photo", async () => {
    const photo = {
      ...fakePixels,
      data: Uint8ClampedArray.from({ length: fakePixels.data.length }, (_unused, index) => (index % 4 === 3 ? 255 : 60 + index * 7)),
    };
    vi.mocked(previewPixels).mockReturnValue(photo);
    const { wrapper, sendTextMessage } = mountCard();
    await settle();
    const auto = wrapper.get('[data-testid="retouch-auto"]');
    await auto.trigger("click");
    expect(sendTextMessage).toHaveBeenCalledWith(autoRequestText("/p/a.jpg", photoStats(photo.data)));
    expect(photoStats(photo.data).meanLuma).toBeGreaterThan(0);
    expect(auto.text()).toContain("Asked the agent");
  });

  describe("masks", () => {
    const skyMask = { name: "sky", shape: { kind: "linear" as const, x1: 0.5, y1: 0, x2: 0.5, y2: 0.5 }, adjustments: { exposure: -0.5 } };
    const maskedCard = () =>
      mount(View, {
        props: {
          selectedResult: { ...resultWith(), data: { imagePath: "/p/a.jpg", adjustments: agentAdjustments, geometry: agentGeometry, masks: [skyMask] } },
          sendTextMessage: vi.fn(() => true),
        },
      });

    it("paints with the agent's masks and offers to show them only when there are any", async () => {
      const wrapper = maskedCard();
      await settle();
      expect(lastPaint()?.[6]).toEqual([skyMask]);
      expect(wrapper.find('[data-testid="retouch-show-masks"]').text()).toContain("Show masks (1)");
      const plain = mountCard();
      await settle();
      expect(plain.wrapper.find('[data-testid="retouch-show-masks"]').exists()).toBe(false);
    });

    it("lays the mask overlay over the photo while asked to, and not over the original", async () => {
      const wrapper = maskedCard();
      await settle();
      expect(wrapper.find('[data-testid="retouch-mask-overlay"]').exists()).toBe(false);
      await wrapper.get('[data-testid="retouch-show-masks"]').trigger("click");
      await settle();
      expect(wrapper.find('[data-testid="retouch-mask-overlay"]').exists()).toBe(true);
      expect(paintMaskOverlay).toHaveBeenCalled();
      await wrapper.get('[data-testid="retouch-compare"]').trigger("click");
      expect(wrapper.find('[data-testid="retouch-mask-overlay"]').exists()).toBe(false);
    });

    it("moves the masks into the whole frame while the crop is edited", async () => {
      const crop = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 };
      const wrapper = mount(View, {
        props: {
          selectedResult: {
            ...resultWith(),
            data: { imagePath: "/p/a.jpg", adjustments: agentAdjustments, geometry: { ...agentGeometry, crop }, masks: [skyMask] },
          },
          sendTextMessage: vi.fn(() => true),
        },
      });
      await settle();
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      await settle();
      expect(lastPaint()?.[6]).toEqual(masksInWholeFrame([skyMask], crop));
    });

    it("saves with the masks where they are set, even while the crop is edited", async () => {
      const crop = { x: 0.2, y: 0.2, width: 0.5, height: 0.5 };
      const wrapper = mount(View, {
        props: {
          selectedResult: {
            ...resultWith(),
            data: { imagePath: "/p/a.jpg", adjustments: agentAdjustments, geometry: { ...agentGeometry, crop }, masks: [skyMask] },
          },
          sendTextMessage: vi.fn(() => true),
        },
      });
      await settle();
      await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
      await wrapper
        .findAll("button")
        .find((button) => button.text().includes("Save as JPEG"))
        ?.trigger("click");
      await settle();
      expect(vi.mocked(saveFullResolution).mock.calls.at(-1)?.[1].masks).toEqual([skyMask]);
      expect(vi.mocked(saveFullResolution).mock.calls.at(-1)?.[2]).toEqual({ ...agentGeometry, crop });
    });

    it("hands the masks back with the values", async () => {
      const sendTextMessage = vi.fn(() => true);
      const wrapper = mount(View, {
        props: {
          selectedResult: { ...resultWith(), data: { imagePath: "/p/a.jpg", adjustments: agentAdjustments, geometry: agentGeometry, masks: [skyMask] } },
          sendTextMessage,
        },
      });
      await settle();
      await wrapper
        .findAll("button")
        .find((button) => button.text().includes("Send these values"))
        ?.trigger("click");
      expect(sendTextMessage).toHaveBeenCalledWith(handBackText("/p/a.jpg", agentAdjustments, agentGeometry, null, [skyMask]));
    });
  });

  it("keeps the orientation buttons disabled until the photo has loaded", async () => {
    vi.mocked(loadGrantedImage).mockReturnValue(new Promise(() => undefined));
    const { wrapper } = mountCard();
    await settle();
    ["rotate-left", "rotate-right", "flip-horizontal", "flip-vertical", "crop", "filter-none", "filter-warm", "auto"].forEach((name) => {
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
      handBackText("/p/a.jpg", { ...agentAdjustments, exposure: 1 }, { ...agentGeometry, straighten: 4, rotate: 90 }, null),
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
