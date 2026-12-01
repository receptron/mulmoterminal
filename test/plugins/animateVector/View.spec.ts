import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildAnimateResult } from "../../../plugins/animateVector/execute";

vi.mock("../../../plugins/retouchPhoto/download", () => ({ download: vi.fn() }));
const { download } = await import("../../../plugins/retouchPhoto/download");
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
const result = (extra: Record<string, unknown> = {}): ToolResultComplete => {
  const { data, message } = buildAnimateResult({ ...args, ...extra });
  return { toolName: "animateVector", uuid: "u1", message, data };
};

// The card's clock: requestAnimationFrame callbacks run when the test advances them, at a time it chooses.
const frames: FrameRequestCallback[] = [];
let clockMs = 0;
beforeEach(() => {
  frames.length = 0;
  clockMs = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clockMs);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  vi.mocked(download).mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function advanceTo(ms: number) {
  clockMs = ms;
  const pending = frames.splice(0);
  pending.forEach((callback) => callback(ms));
  await Promise.resolve();
}

const timeLabel = (wrapper: ReturnType<typeof mount>) => wrapper.get('[data-testid="animate-time-label"]').text();

describe("animateVector card", () => {
  it("plays from the start, showing the frame at the play head, and loops", async () => {
    const wrapper = mount(View, { props: { selectedResult: result() } });
    const first = wrapper.get('[data-testid="animate-preview"]').attributes("src");
    await advanceTo(500);
    expect(timeLabel(wrapper)).toBe("0.50 s of 2 s");
    expect(wrapper.get('[data-testid="animate-preview"]').attributes("src")).not.toBe(first);
    await advanceTo(2500);
    expect(timeLabel(wrapper)).toBe("0.50 s of 2 s");
  });

  it("stops at the end when it does not loop, and starts over on play", async () => {
    const wrapper = mount(View, { props: { selectedResult: result({ loop: false }) } });
    await advanceTo(2500);
    expect(timeLabel(wrapper)).toBe("2.00 s of 2 s");
    expect(frames).toHaveLength(0);
    await wrapper.get('[data-testid="animate-play"]').trigger("click");
    await advanceTo(3000);
    expect(timeLabel(wrapper)).toBe("0.50 s of 2 s");
  });

  it("pauses, and the time slider shows the frame it points at", async () => {
    const wrapper = mount(View, { props: { selectedResult: result() } });
    await wrapper.get('[data-testid="animate-play"]').trigger("click");
    await wrapper.get("#animate-time").setValue("1.25");
    await advanceTo(9000);
    expect(timeLabel(wrapper)).toBe("1.25 s of 2 s");
  });

  it("stops playing when the time slider is moved while it plays, holding the frame it points at", async () => {
    const wrapper = mount(View, { props: { selectedResult: result() } });
    await advanceTo(300);
    await wrapper.get("#animate-time").setValue("1.5");
    await advanceTo(9000);
    expect(timeLabel(wrapper)).toBe("1.50 s of 2 s");
  });

  it("saves the animated SVG, looping as the card is set, and the frame at the play head", async () => {
    const wrapper = mount(View, { props: { selectedResult: result() } });
    await wrapper.get('[data-testid="animate-loop"]').setValue(false);
    await wrapper.get("#animate-time").setValue("1");
    await wrapper.get('[data-testid="animate-save-svg"]').trigger("click");
    await wrapper.get('[data-testid="animate-save-frame"]').trigger("click");
    const [animatedCall, frameCall] = vi.mocked(download).mock.calls;
    expect(animatedCall?.[1]).toBe("Intro.svg");
    expect(await animatedCall?.[0].text()).toContain('repeatCount="1"');
    expect(frameCall?.[1]).toBe("Intro-1s.svg");
    expect(await frameCall?.[0].text()).toContain("translate(50 0)");
  });

  it("draws nothing for data that is not an animation", () => {
    expect(mount(View, { props: { selectedResult: { toolName: "animateVector", uuid: "u1", message: "", data: { duration: "x" } } } }).html()).toBe(
      "<!--v-if-->",
    );
  });
});
