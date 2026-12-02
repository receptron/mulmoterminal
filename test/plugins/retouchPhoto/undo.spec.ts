import { describe, it, expect, vi, beforeEach } from "vitest";
import { agentAdjustments, lastPaint, mountCard, resetCardMocks, settle } from "./viewHarness";

vi.mock("../../../plugins/retouchPhoto/canvasRender", () => ({
  loadGrantedImage: vi.fn(),
  previewPixels: vi.fn(),
  thumbnailPixels: vi.fn(),
  paintPreview: vi.fn(),
  paintMaskOverlay: vi.fn(),
  saveFullResolution: vi.fn(),
}));

beforeEach(resetCardMocks);

type Card = ReturnType<typeof mountCard>["wrapper"];

/** A slider moved and let go: `change` is where the card keeps it. */
async function slide(wrapper: Card, id: string, value: string) {
  const slider = wrapper.get(`#${id}`);
  await slider.setValue(value);
  await slider.trigger("change");
  await settle();
}

const exposure = () => {
  const adjustments = lastPaint()?.[2];
  return adjustments && typeof adjustments === "object" && "exposure" in adjustments ? adjustments.exposure : undefined;
};
const disabled = (wrapper: Card, name: "undo" | "redo") => wrapper.get(`[data-testid="retouch-${name}"]`).attributes("disabled") !== undefined;

describe("retouchPhoto undo and redo", () => {
  it("undoes a kept slider move and redoes it", async () => {
    const { wrapper } = mountCard();
    await settle();
    expect([disabled(wrapper, "undo"), disabled(wrapper, "redo")]).toEqual([true, true]);
    await slide(wrapper, "retouch-exposure", "1.5");
    expect(exposure()).toBe(1.5);
    await wrapper.get('[data-testid="retouch-undo"]').trigger("click");
    await settle();
    expect(exposure()).toBe(agentAdjustments.exposure);
    await wrapper.get('[data-testid="retouch-redo"]').trigger("click");
    await settle();
    expect(exposure()).toBe(1.5);
  });

  it("answers the keys on the card", async () => {
    const { wrapper } = mountCard();
    await settle();
    await slide(wrapper, "retouch-exposure", "1.5");
    const card = wrapper.get('[data-testid="retouch-card"]');
    await card.trigger("keydown", { key: "z", ctrlKey: true });
    await settle();
    expect(exposure()).toBe(agentAdjustments.exposure);
    await card.trigger("keydown", { key: "y", ctrlKey: true });
    await settle();
    expect(exposure()).toBe(1.5);
  });

  // A slider let go where it was saves again; that is not a step.
  it("records no step for a save that changed nothing", async () => {
    const { wrapper } = mountCard();
    await settle();
    await wrapper.get("#retouch-exposure").trigger("change");
    await settle();
    expect(disabled(wrapper, "undo")).toBe(true);
  });

  it("records no step for a reset that changed nothing", async () => {
    const { wrapper } = mountCard();
    await settle();
    await wrapper.get('[data-testid="retouch-reset"]').trigger("click");
    await settle();
    expect(disabled(wrapper, "undo")).toBe(true);
  });

  it("puts the crop ratio back with the crop it chose", async () => {
    const { wrapper } = mountCard();
    await settle();
    await wrapper.get('[data-testid="retouch-crop"]').trigger("click");
    await wrapper.get("#retouch-crop-aspect").setValue("16:9");
    await settle();
    const aspect = () => wrapper.get<HTMLSelectElement>("#retouch-crop-aspect").element.value;
    await wrapper.get('[data-testid="retouch-undo"]').trigger("click");
    await settle();
    expect(aspect()).toBe("free");
    await wrapper.get('[data-testid="retouch-redo"]').trigger("click");
    await settle();
    expect(aspect()).toBe("16:9");
    await wrapper.get("#retouch-crop-aspect").setValue("free");
    await settle();
    await wrapper.get('[data-testid="retouch-undo"]').trigger("click");
    await settle();
    expect(aspect()).toBe("16:9");
  });

  it("undoes the move back to the agent's values", async () => {
    const { wrapper } = mountCard();
    await settle();
    await slide(wrapper, "retouch-exposure", "1.5");
    await wrapper.get('[data-testid="retouch-reset"]').trigger("click");
    await settle();
    expect(exposure()).toBe(agentAdjustments.exposure);
    await wrapper.get('[data-testid="retouch-undo"]').trigger("click");
    await settle();
    expect(exposure()).toBe(1.5);
  });
});
