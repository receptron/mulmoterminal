import { describe, it, expect, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildComposeResult } from "../../../plugins/composeLayers/execute";

vi.mock("../../../plugins/composeLayers/canvasExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../plugins/composeLayers/canvasExport")>();
  return { ...actual, loadLayerImages: vi.fn(), paintComposition: vi.fn(), exportComposition: vi.fn() };
});
const { exportComposition, loadLayerImages, paintComposition } = await import("../../../plugins/composeLayers/canvasExport");
const View = (await import("../../../plugins/composeLayers/View.vue")).default;

function resultFor(args: Record<string, unknown>, viewState?: Record<string, unknown>): ToolResultComplete {
  const { data, message } = buildComposeResult(args);
  return { toolName: "composeLayers", uuid: "u1", message, data, ...(viewState ? { viewState } : {}) };
}

/** Past the photo load and the animation frame the paint waits for. */
async function settle(): Promise<void> {
  await flushPromises();
  await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
}

const mountCard = (args: Record<string, unknown>, viewState?: Record<string, unknown>) =>
  mount(View, { props: { selectedResult: resultFor(args, viewState), sendTextMessage: vi.fn(() => true) } });

describe("composeLayers card", () => {
  beforeEach(() => {
    vi.mocked(loadLayerImages).mockReset().mockResolvedValue({ images: new Map(), failed: [] });
    vi.mocked(paintComposition).mockReset();
    vi.mocked(exportComposition).mockReset().mockResolvedValue(undefined);
  });

  // The title area stays (it lays out the toolbar) but holds nothing for an untitled composition.
  it("shows no title for an untitled composition", () => {
    const untitled = mountCard({ width: 100, height: 50, layers: [] });
    expect(untitled.get('[data-testid="compose-title"]').text()).toBe("");
    expect(untitled.get('[data-testid="compose-title"]').attributes("title")).toBeUndefined();
    expect(mountCard({ title: "Poster", width: 100, height: 50, layers: [] }).get('[data-testid="compose-title"]').text()).toContain("Poster");
  });

  it("shows the title and note, and paints the document once its photos are in", async () => {
    const wrapper = mountCard({ title: "Poster", note: "For the fair", width: 800, height: 400, layers: [{ kind: "fill" }] });
    expect(wrapper.text()).toContain("Poster");
    expect(wrapper.text()).toContain("For the fair");
    expect(paintComposition).not.toHaveBeenCalled();
    await settle();
    const [, composition, , scale] = vi.mocked(paintComposition).mock.calls.at(-1) ?? [];
    expect(composition).toMatchObject({ title: "Poster", width: 800, height: 400 });
    expect(scale).toBe(1);
  });

  it("paints a large document smaller in the preview", async () => {
    mountCard({ width: 3200, height: 1600, layers: [] });
    await settle();
    expect(vi.mocked(paintComposition).mock.calls.at(-1)?.[3]).toBe(0.5);
  });

  it("names each photo that could not be loaded", async () => {
    vi.mocked(loadLayerImages).mockResolvedValue({ images: new Map(), failed: ["/p/a.jpg"] });
    const wrapper = mountCard({ layers: [{ kind: "image", path: "/p/a.jpg" }] });
    await flushPromises();
    expect(wrapper.findAll('[data-testid="compose-image-failed"]').map((line) => line.text())).toEqual([expect.stringContaining("/p/a.jpg")]);
  });

  it("exports at the document's size, or twice it when asked, as PNG or JPEG", async () => {
    const wrapper = mountCard({ title: "Poster", width: 100, height: 50, layers: [] });
    await flushPromises();
    await wrapper.get('[data-testid="compose-save-png"]').trigger("click");
    await wrapper.get('[data-testid="compose-double"]').setValue(true);
    await wrapper.get('[data-testid="compose-save-jpeg"]').trigger("click");
    await flushPromises();
    expect(vi.mocked(exportComposition).mock.calls.map(([, , scale, format, fileName]) => [scale, format, fileName])).toEqual([
      [1, "png", "Poster.png"],
      [2, "jpeg", "Poster@2x.jpg"],
    ]);
  });

  it("offers no 2x export for a document too large to draw at twice its size", async () => {
    const wrapper = mountCard({ width: 4096, height: 4096, layers: [] });
    await flushPromises();
    expect(wrapper.get('[data-testid="compose-double"]').attributes()).toHaveProperty("disabled");
  });

  it("draws nothing for data that is not a document", () => {
    const wrapper = mount(View, {
      props: { selectedResult: { toolName: "composeLayers", uuid: "u1", message: "", data: { width: "x" } }, sendTextMessage: vi.fn(() => true) },
    });
    expect(wrapper.html()).toBe("<!--v-if-->");
  });

  describe("editing", () => {
    const poster = {
      title: "Poster",
      width: 400,
      height: 200,
      layers: [
        { kind: "fill", name: "back" },
        { kind: "text", name: "headline", text: "Hi" },
      ],
    };
    const keptDocument = (wrapper: ReturnType<typeof mountCard>) => {
      const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
      const viewState = update && typeof update === "object" && "viewState" in update ? update.viewState : undefined;
      return viewState && typeof viewState === "object" && "composition" in viewState ? viewState.composition : undefined;
    };

    it("edits the selected layer, redraws while typing, and keeps it once the field is set", async () => {
      const wrapper = mountCard(poster);
      await flushPromises();
      await wrapper.get('[data-testid="compose-layer-select-1"]').trigger("click");
      const x = wrapper.get("#compose-x");
      if (!(x.element instanceof HTMLInputElement)) throw new Error("no x field");
      x.element.value = "30";
      await x.trigger("input");
      expect(wrapper.emitted("updateResult")).toBeUndefined();
      await x.trigger("change");
      expect(keptDocument(wrapper)).toMatchObject({ layers: [{ name: "back" }, { name: "headline", x: 30 }] });
    });

    it("keeps a reorder, a hide and a delete at once, the selection following its layer", async () => {
      const wrapper = mountCard(poster);
      await flushPromises();
      await wrapper.get('[data-testid="compose-layer-select-1"]').trigger("click");
      await wrapper.get('[data-testid="compose-layer-backward"]').trigger("click");
      expect(keptDocument(wrapper)).toMatchObject({ layers: [{ name: "headline" }, { name: "back" }] });
      expect(wrapper.get('[data-testid="compose-layer-select-0"]').attributes("aria-pressed")).toBe("true");
      await wrapper.get('[data-testid="compose-layer-visible-1"]').trigger("click");
      expect(keptDocument(wrapper)).toMatchObject({ layers: [{ name: "headline" }, { name: "back", visible: false }] });
      await wrapper.get('[data-testid="compose-layer-remove"]').trigger("click");
      expect(keptDocument(wrapper)).toMatchObject({ layers: [{ name: "back" }] });
      expect(wrapper.find('[data-testid="compose-select-hint"]').exists()).toBe(true);
    });

    it("duplicates the selected layer and selects the copy", async () => {
      const wrapper = mountCard(poster);
      await flushPromises();
      await wrapper.get('[data-testid="compose-layer-select-0"]').trigger("click");
      await wrapper.get('[data-testid="compose-layer-duplicate"]').trigger("click");
      expect(keptDocument(wrapper)).toMatchObject({ layers: [{ name: "back" }, { name: "back 2" }, { name: "headline" }] });
      expect(wrapper.get('[data-testid="compose-layer-select-1"]').attributes("aria-pressed")).toBe("true");
    });

    it("shows the user's document from viewState, exports it, sends it back, and goes back to the agent's", async () => {
      const edited = { ...buildComposeResult(poster).data, layers: [] };
      delete edited.note;
      const sendTextMessage = vi.fn(() => true);
      const wrapper = mount(View, { props: { selectedResult: resultFor(poster, { composition: edited }), sendTextMessage } });
      await flushPromises();
      expect(wrapper.findAll("li")).toHaveLength(0);
      await wrapper.get('[data-testid="compose-save-png"]').trigger("click");
      expect(vi.mocked(exportComposition).mock.calls.at(-1)?.[0]).toMatchObject({ layers: [] });
      await wrapper.get('[data-testid="compose-send"]').trigger("click");
      expect(sendTextMessage).toHaveBeenCalledWith(expect.stringContaining('"layers":[]'));
      expect(wrapper.get('[data-testid="compose-send"]').text()).toContain("Sent");
      await wrapper.get('[data-testid="compose-reset"]').trigger("click");
      expect(wrapper.findAll("li")).toHaveLength(2);
      expect(keptDocument(wrapper)).toMatchObject({ layers: [{ name: "back" }, { name: "headline" }] });
    });
  });
});
