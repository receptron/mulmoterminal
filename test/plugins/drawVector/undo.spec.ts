import { describe, it, expect, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildDrawResult } from "../../../plugins/drawVector/execute";

const View = (await import("../../../plugins/drawVector/View.vue")).default;

const logo = { title: "Logo", width: 200, height: 100, objects: [{ kind: "rect", name: "box", width: 20, height: 20, x: 50, y: 50 }] };

function result(): ToolResultComplete {
  const { data, message } = buildDrawResult(logo);
  return { toolName: "drawVector", uuid: "u1", message, data };
}

const mountCard = () => mount(View, { props: { selectedResult: result(), sendTextMessage: vi.fn(() => true) }, attachTo: document.body });

/** Whether the one object is visible in the drawing the card last kept. */
function keptVisible(wrapper: ReturnType<typeof mountCard>): unknown {
  const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
  const viewState = update && typeof update === "object" && "viewState" in update ? update.viewState : undefined;
  const drawing = viewState && typeof viewState === "object" && "drawing" in viewState ? viewState.drawing : undefined;
  const objects = drawing && typeof drawing === "object" && "objects" in drawing && Array.isArray(drawing.objects) ? drawing.objects : [];
  const [first] = objects;
  return first && typeof first === "object" && "visible" in first ? first.visible : undefined;
}

const button = (wrapper: ReturnType<typeof mountCard>, name: "undo" | "redo") => wrapper.get(`[data-testid="draw-${name}"]`);

describe("drawVector undo and redo", () => {
  it("has nothing to undo or redo before a change", () => {
    const wrapper = mountCard();
    expect(button(wrapper, "undo").attributes("disabled")).toBeDefined();
    expect(button(wrapper, "redo").attributes("disabled")).toBeDefined();
    wrapper.unmount();
  });

  it("undoes a kept change and redoes it, keeping each step", async () => {
    const wrapper = mountCard();
    await wrapper.get('[data-testid="draw-row-visible-0"]').trigger("click");
    expect(keptVisible(wrapper)).toBe(false);
    await button(wrapper, "undo").trigger("click");
    expect(keptVisible(wrapper)).toBe(true);
    expect(button(wrapper, "undo").attributes("disabled")).toBeDefined();
    await button(wrapper, "redo").trigger("click");
    expect(keptVisible(wrapper)).toBe(false);
    expect(button(wrapper, "redo").attributes("disabled")).toBeDefined();
    wrapper.unmount();
  });

  it("answers Cmd+Z and Shift+Cmd+Z on the card, and Ctrl+Y", async () => {
    const wrapper = mountCard();
    const card = wrapper.get('[data-testid="draw-card"]');
    await wrapper.get('[data-testid="draw-row-visible-0"]').trigger("click");
    await card.trigger("keydown", { key: "z", metaKey: true });
    expect(keptVisible(wrapper)).toBe(true);
    await card.trigger("keydown", { key: "Z", metaKey: true, shiftKey: true });
    expect(keptVisible(wrapper)).toBe(false);
    await card.trigger("keydown", { key: "z", ctrlKey: true });
    await card.trigger("keydown", { key: "y", ctrlKey: true });
    expect(keptVisible(wrapper)).toBe(false);
    wrapper.unmount();
  });

  // The undo button turns disabled once there is nothing left to undo, which drops focus to the page.
  it("keeps the keys on the card after the last undo by the button", async () => {
    const wrapper = mountCard();
    await wrapper.get('[data-testid="draw-row-visible-0"]').trigger("click");
    const undo = button(wrapper, "undo");
    if (undo.element instanceof HTMLElement) undo.element.focus();
    await undo.trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(wrapper.get('[data-testid="draw-card"]').element);
    wrapper.unmount();
  });

  // The drawing's surface prevents the press's default for its drags, which stops the browser moving focus.
  it("takes focus when the drawing is pressed, and leaves a control's press to the control", async () => {
    const wrapper = mountCard();
    await wrapper.get('[data-testid="draw-handles"]').trigger("pointerdown", { clientX: 5, clientY: 5, pointerId: 1 });
    expect(document.activeElement).toBe(wrapper.get('[data-testid="draw-card"]').element);
    const undo = wrapper.get('[data-testid="draw-reset"]');
    if (undo.element instanceof HTMLElement) undo.element.focus();
    await undo.trigger("pointerdown", { pointerId: 2 });
    expect(document.activeElement).toBe(undo.element);
    wrapper.unmount();
  });

  it("leaves Cmd+Z in a field to the field", async () => {
    const wrapper = mountCard();
    await wrapper.get('[data-testid="draw-row-visible-0"]').trigger("click");
    await wrapper.get('[data-testid="draw-row-select-0"]').trigger("click");
    const emitted = wrapper.emitted("updateResult")?.length;
    await wrapper.get("#draw-name").trigger("keydown", { key: "z", metaKey: true });
    expect(wrapper.emitted("updateResult")?.length).toBe(emitted);
    expect(keptVisible(wrapper)).toBe(false);
    wrapper.unmount();
  });

  it("undoes going back to the agent's version", async () => {
    const wrapper = mountCard();
    await wrapper.get('[data-testid="draw-row-visible-0"]').trigger("click");
    await wrapper.get('[data-testid="draw-reset"]').trigger("click");
    expect(keptVisible(wrapper)).toBe(true);
    await button(wrapper, "undo").trigger("click");
    expect(keptVisible(wrapper)).toBe(false);
    wrapper.unmount();
  });
});
