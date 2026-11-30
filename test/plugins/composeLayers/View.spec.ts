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

function resultFor(args: Record<string, unknown>): ToolResultComplete {
  const { data, message } = buildComposeResult(args);
  return { toolName: "composeLayers", uuid: "u1", message, data };
}

const mountCard = (args: Record<string, unknown>) => mount(View, { props: { selectedResult: resultFor(args) } });

describe("composeLayers card", () => {
  beforeEach(() => {
    vi.mocked(loadLayerImages).mockReset().mockResolvedValue({ images: new Map(), failed: [] });
    vi.mocked(paintComposition).mockReset();
    vi.mocked(exportComposition).mockReset().mockResolvedValue(undefined);
  });

  it("shows the title and note, and paints the document once its photos are in", async () => {
    const wrapper = mountCard({ title: "Poster", note: "For the fair", width: 800, height: 400, layers: [{ kind: "fill" }] });
    expect(wrapper.text()).toContain("Poster");
    expect(wrapper.text()).toContain("For the fair");
    expect(paintComposition).not.toHaveBeenCalled();
    await flushPromises();
    const [, composition, , scale] = vi.mocked(paintComposition).mock.calls.at(-1) ?? [];
    expect(composition).toMatchObject({ title: "Poster", width: 800, height: 400 });
    expect(scale).toBe(1);
  });

  it("paints a large document smaller in the preview", async () => {
    mountCard({ width: 3200, height: 1600, layers: [] });
    await flushPromises();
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
    const wrapper = mount(View, { props: { selectedResult: { toolName: "composeLayers", uuid: "u1", message: "", data: { width: "x" } } } });
    expect(wrapper.html()).toBe("<!--v-if-->");
  });
});
