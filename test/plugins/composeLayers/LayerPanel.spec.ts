import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import { readComposition } from "../../../plugins/composeLayers/composition";
import LayerPanel from "../../../plugins/composeLayers/LayerPanel.vue";

const { layers } = readComposition({
  layers: [
    { kind: "fill", name: "back" },
    { kind: "text", name: "title", visible: false },
    { kind: "shape", name: "badge", locked: true },
  ],
}).composition;

const panel = (selected: number | null = null, disabled = false) => mount(LayerPanel, { props: { layers, selected, disabled } });

describe("LayerPanel", () => {
  it("lists the top layer first, with its visibility and lock", () => {
    const wrapper = panel();
    expect(wrapper.findAll("li").map((row) => row.text())).toEqual([
      expect.stringContaining("badge"),
      expect.stringContaining("title"),
      expect.stringContaining("back"),
    ]);
    expect(wrapper.get('[data-testid="compose-layer-visible-1"]').attributes("aria-pressed")).toBe("false");
    expect(wrapper.get('[data-testid="compose-layer-locked-2"]').attributes("aria-pressed")).toBe("true");
  });

  it("selects, toggles, and reorders by dropping one row on another", async () => {
    const wrapper = panel();
    await wrapper.get('[data-testid="compose-layer-select-1"]').trigger("click");
    await wrapper.get('[data-testid="compose-layer-visible-0"]').trigger("click");
    await wrapper.get('[data-testid="compose-layer-locked-2"]').trigger("click");
    await wrapper.get('[data-testid="compose-layer-1"]').trigger("dragstart");
    await wrapper.get('[data-testid="compose-layer-1"]').trigger("drop");
    await wrapper.get('[data-testid="compose-layer-0"]').trigger("dragstart");
    await wrapper.get('[data-testid="compose-layer-2"]').trigger("drop");
    await wrapper.get('[data-testid="compose-layer-1"]').trigger("drop");
    expect(wrapper.emitted("select")).toEqual([[1]]);
    expect(wrapper.emitted("toggle")).toEqual([
      [0, "visible"],
      [2, "locked"],
    ]);
    // A row dropped on itself moves nothing, and a drop with no row being dragged does nothing either.
    expect(wrapper.emitted("move")).toEqual([[0, 2]]);
  });

  it("moves the selected layer up and down the stack, but not past either end", async () => {
    const middle = panel(1);
    await middle.get('[data-testid="compose-layer-forward"]').trigger("click");
    await middle.get('[data-testid="compose-layer-backward"]').trigger("click");
    expect(middle.emitted("move")).toEqual([
      [1, 2],
      [1, 0],
    ]);
    expect(panel(2).get('[data-testid="compose-layer-forward"]').attributes()).toHaveProperty("disabled");
    expect(panel(0).get('[data-testid="compose-layer-backward"]').attributes()).toHaveProperty("disabled");
  });

  it("duplicates and deletes the selected layer, and offers neither with none selected", async () => {
    const wrapper = panel(1);
    await wrapper.get('[data-testid="compose-layer-duplicate"]').trigger("click");
    await wrapper.get('[data-testid="compose-layer-remove"]').trigger("click");
    expect(wrapper.emitted("duplicate")).toEqual([[1]]);
    expect(wrapper.emitted("remove")).toEqual([[1]]);
    expect(panel().find('[data-testid="compose-layer-duplicate"]').exists()).toBe(false);
  });

  it("does nothing while the card is not ready", () => {
    const wrapper = panel(1, true);
    expect(wrapper.get('[data-testid="compose-layer-select-0"]').attributes()).toHaveProperty("disabled");
    expect(wrapper.get("li").attributes("draggable")).toBe("false");
  });
});
