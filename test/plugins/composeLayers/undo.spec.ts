import { describe, it, expect, vi, beforeEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildComposeResult } from "../../../plugins/composeLayers/execute";

vi.mock("../../../plugins/composeLayers/canvasExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../plugins/composeLayers/canvasExport")>();
  return { ...actual, loadLayerImages: vi.fn(), paintComposition: vi.fn(), exportComposition: vi.fn() };
});
const { loadLayerImages } = await import("../../../plugins/composeLayers/canvasExport");
const View = (await import("../../../plugins/composeLayers/View.vue")).default;

const poster = { title: "Poster", width: 400, height: 200, layers: [{ kind: "fill", name: "back" }] };

function result(): ToolResultComplete {
  const { data, message } = buildComposeResult(poster);
  return { toolName: "composeLayers", uuid: "u1", message, data };
}

const mountCard = () => mount(View, { props: { selectedResult: result(), sendTextMessage: vi.fn(() => true) }, attachTo: document.body });
type Card = ReturnType<typeof mountCard>;

/** Whether the one layer is visible in the composition the card last kept. */
function keptVisible(wrapper: Card): unknown {
  const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
  const viewState = update && typeof update === "object" && "viewState" in update ? update.viewState : undefined;
  const composition = viewState && typeof viewState === "object" && "composition" in viewState ? viewState.composition : undefined;
  const layers = composition && typeof composition === "object" && "layers" in composition && Array.isArray(composition.layers) ? composition.layers : [];
  const [first] = layers;
  return first && typeof first === "object" && "visible" in first ? first.visible : undefined;
}

const disabled = (wrapper: Card, name: "undo" | "redo") => wrapper.get(`[data-testid="compose-${name}"]`).attributes("disabled") !== undefined;

describe("composeLayers undo and redo", () => {
  beforeEach(() => {
    vi.mocked(loadLayerImages).mockReset().mockResolvedValue({ images: new Map(), failed: [] });
  });

  it("undoes a kept change by the button and redoes it by the keys", async () => {
    const wrapper = mountCard();
    await flushPromises();
    expect([disabled(wrapper, "undo"), disabled(wrapper, "redo")]).toEqual([true, true]);
    await wrapper.get('[data-testid="compose-layer-visible-0"]').trigger("click");
    expect(keptVisible(wrapper)).toBe(false);
    await wrapper.get('[data-testid="compose-undo"]').trigger("click");
    expect(keptVisible(wrapper)).toBe(true);
    await wrapper.get('[data-testid="compose-card"]').trigger("keydown", { key: "Z", metaKey: true, shiftKey: true });
    expect(keptVisible(wrapper)).toBe(false);
    expect(disabled(wrapper, "redo")).toBe(true);
    wrapper.unmount();
  });

  it("undoes going back to the agent's version", async () => {
    const wrapper = mountCard();
    await flushPromises();
    await wrapper.get('[data-testid="compose-layer-visible-0"]').trigger("click");
    await wrapper.get('[data-testid="compose-reset"]').trigger("click");
    expect(keptVisible(wrapper)).not.toBe(false);
    await wrapper.get('[data-testid="compose-card"]').trigger("keydown", { key: "z", ctrlKey: true });
    expect(keptVisible(wrapper)).toBe(false);
    wrapper.unmount();
  });
});
