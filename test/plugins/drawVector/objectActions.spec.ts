import { describe, it, expect, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildDrawResult } from "../../../plugins/drawVector/execute";

const View = (await import("../../../plugins/drawVector/View.vue")).default;

const scene = {
  title: "Scene",
  width: 200,
  height: 100,
  objects: [
    { kind: "rect", name: "back", width: 20, height: 20, x: 10, y: 10 },
    { kind: "ellipse", name: "dot", cx: 60, cy: 50, rx: 10, ry: 10 },
  ],
};

function result(): ToolResultComplete {
  const { data, message } = buildDrawResult(scene);
  return { toolName: "drawVector", uuid: "u1", message, data };
}

const mountCard = () => mount(View, { props: { selectedResult: result(), sendTextMessage: vi.fn(() => true) }, attachTo: document.body });
type Card = ReturnType<typeof mountCard>;

/** The names in the drawing the card last kept, bottom first. */
function keptNames(wrapper: Card): unknown[] {
  const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
  const viewState = update && typeof update === "object" && "viewState" in update ? update.viewState : undefined;
  const drawing = viewState && typeof viewState === "object" && "drawing" in viewState ? viewState.drawing : undefined;
  const objects = drawing && typeof drawing === "object" && "objects" in drawing && Array.isArray(drawing.objects) ? drawing.objects : [];
  return objects.map((object: unknown) => (object && typeof object === "object" && "name" in object ? object.name : undefined));
}

const pick = (wrapper: Card, index: number) => wrapper.get(`[data-testid="draw-row-select-${index}"]`).trigger("click");

describe("drawVector delete and duplicate", () => {
  it("deletes the selected object by its button, and the step can be undone", async () => {
    const wrapper = mountCard();
    await pick(wrapper, 1);
    const remove = wrapper.get('[data-testid="draw-remove"]');
    if (remove.element instanceof HTMLElement) remove.element.focus();
    await remove.trigger("click");
    expect(keptNames(wrapper)).toEqual(["back"]);
    expect(wrapper.find('[data-testid="draw-remove"]').exists()).toBe(false);
    await flushPromises();
    expect(document.activeElement).toBe(wrapper.get('[data-testid="draw-card"]').element);
    await wrapper.get('[data-testid="draw-undo"]').trigger("click");
    expect(keptNames(wrapper)).toEqual(["back", "dot"]);
    wrapper.unmount();
  });

  it("duplicates the one selected object above it, and selects the copy", async () => {
    const wrapper = mountCard();
    await pick(wrapper, 0);
    await wrapper.get('[data-testid="draw-duplicate"]').trigger("click");
    expect(keptNames(wrapper)).toEqual(["back", "back 2", "dot"]);
    expect(wrapper.get('[data-testid="draw-row-select-1"]').attributes("aria-pressed")).toBe("true");
    wrapper.unmount();
  });

  it("answers Delete and Cmd+D on the card, and leaves them to a field", async () => {
    const wrapper = mountCard();
    const card = wrapper.get('[data-testid="draw-card"]');
    await pick(wrapper, 0);
    await card.trigger("keydown", { key: "d", metaKey: true });
    expect(keptNames(wrapper)).toEqual(["back", "back 2", "dot"]);
    await card.trigger("keydown", { key: "Backspace" });
    expect(keptNames(wrapper)).toEqual(["back", "dot"]);
    await pick(wrapper, 0);
    await wrapper.get("#draw-name").trigger("keydown", { key: "Backspace" });
    expect(keptNames(wrapper)).toEqual(["back", "dot"]);
    wrapper.unmount();
  });

  it("does nothing on Delete with nothing selected", async () => {
    const wrapper = mountCard();
    await wrapper.get('[data-testid="draw-card"]').trigger("keydown", { key: "Delete" });
    expect(wrapper.emitted("updateResult")).toBeUndefined();
    wrapper.unmount();
  });
});
