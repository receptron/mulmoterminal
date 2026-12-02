import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildAnimateResult } from "../../../plugins/animateVector/execute";

const View = (await import("../../../plugins/animateVector/View.vue")).default;

const args = {
  title: "Intro",
  duration: 2,
  objects: [{ kind: "rect", name: "box", width: 10, height: 10 }],
  tracks: [
    {
      name: "box",
      keyframes: [
        { t: 0, x: 0 },
        { t: 2, x: 100 },
      ],
    },
  ],
};

function result(): ToolResultComplete {
  const { data, message } = buildAnimateResult(args);
  return { toolName: "animateVector", uuid: "u1", message, data };
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  // jsdom lays nothing out and has no pointer capture; the timeline needs both to pick a keyframe.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 200, height: 40 }));
  Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const mountCard = () => mount(View, { props: { selectedResult: result(), sendTextMessage: vi.fn(() => true) }, attachTo: document.body });
type Card = ReturnType<typeof mountCard>;

/** How many keyframes the box's track has in the animation the card last kept. */
function keptKeyframes(wrapper: Card): number | undefined {
  const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
  const viewState = update && typeof update === "object" && "viewState" in update ? update.viewState : undefined;
  const animation = viewState && typeof viewState === "object" && "animation" in viewState ? viewState.animation : undefined;
  const tracks = animation && typeof animation === "object" && "tracks" in animation && Array.isArray(animation.tracks) ? animation.tracks : [];
  const [first] = tracks;
  return first && typeof first === "object" && "keyframes" in first && Array.isArray(first.keyframes) ? first.keyframes.length : undefined;
}

async function removeFirstKeyframe(wrapper: Card) {
  await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerdown", { clientX: 0, pointerId: 1 });
  await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerup", { pointerId: 1 });
  await wrapper.get('[data-testid="animate-remove-keyframe"]').trigger("click");
}

describe("animateVector undo and redo", () => {
  it("undoes a removed keyframe by the button and redoes it by the keys", async () => {
    const wrapper = mountCard();
    expect(wrapper.get('[data-testid="animate-undo"]').attributes("disabled")).toBeDefined();
    await removeFirstKeyframe(wrapper);
    expect(keptKeyframes(wrapper)).toBe(1);
    await wrapper.get('[data-testid="animate-undo"]').trigger("click");
    expect(keptKeyframes(wrapper)).toBe(2);
    await wrapper.get('[data-testid="animate-card"]').trigger("keydown", { key: "y", ctrlKey: true });
    expect(keptKeyframes(wrapper)).toBe(1);
    wrapper.unmount();
  });

  // Pressing a keyframe without moving it saves the same animation again; that is not a step.
  it("records no step for a press that changed nothing", async () => {
    const wrapper = mountCard();
    await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerdown", { clientX: 0, pointerId: 1 });
    await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerup", { pointerId: 1 });
    expect(wrapper.get('[data-testid="animate-undo"]').attributes("disabled")).toBeDefined();
    wrapper.unmount();
  });
});
