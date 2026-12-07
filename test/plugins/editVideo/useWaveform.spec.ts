import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref, type Ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { PEAKS_PER_SECOND, type Waveform } from "../../../plugins/editVideo/waveform";
import type { WaveformAnswer } from "../../../plugins/editVideo/waveformClient";

const answers: WaveformAnswer[] = [];
const asked: string[] = [];
vi.mock("../../../plugins/editVideo/waveformClient", () => ({
  fetchWaveform: (videoPath: string) => {
    asked.push(videoPath);
    return Promise.resolve(answers.shift() ?? { state: "working" });
  },
}));
const { useWaveform } = await import("../../../plugins/editVideo/useWaveform");

const waveform: Waveform = { peaksPerSecond: PEAKS_PER_SECOND, peaks: [5] };

function host(videoPath: Ref<string | null>, wanted: Ref<boolean>) {
  const seen: { waveform: Ref<Waveform | null> | null } = { waveform: null };
  const wrapper = mount(
    defineComponent({
      setup() {
        seen.waveform = useWaveform(
          () => videoPath.value,
          () => wanted.value,
        );
        return () => h("div");
      },
    }),
  );
  return { wrapper, waveform: () => seen.waveform?.value ?? null };
}

beforeEach(() => {
  vi.useFakeTimers();
  answers.length = 0;
  asked.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

const tick = async () => {
  await vi.advanceTimersByTimeAsync(1000);
  await flushPromises();
};

describe("useWaveform", () => {
  it("asks nothing until the timeline wants it", async () => {
    const wanted = ref(false);
    host(ref("/v/a.mp4"), wanted);
    await tick();
    expect(asked).toEqual([]);
    wanted.value = true;
    answers.push({ state: "ready", waveform });
    await flushPromises();
    expect(asked).toEqual(["/v/a.mp4"]);
  });

  it("asks again each second while the server decodes, and stops once it has the waveform", async () => {
    answers.push({ state: "working" }, { state: "working" }, { state: "ready", waveform });
    const shown = host(ref("/v/a.mp4"), ref(true));
    await flushPromises();
    expect(shown.waveform()).toBeNull();
    await tick();
    await tick();
    expect(shown.waveform()).toEqual(waveform);
    await tick();
    await tick();
    expect(asked).toHaveLength(3);
  });

  it("stops at an answer of none, and leaves the timeline without a waveform", async () => {
    answers.push({ state: "none" });
    const shown = host(ref("/v/a.mp4"), ref(true));
    await tick();
    await tick();
    expect(asked).toHaveLength(1);
    expect(shown.waveform()).toBeNull();
  });

  it("stops asking when the card goes away", async () => {
    const shown = host(ref("/v/a.mp4"), ref(true));
    await flushPromises();
    shown.wrapper.unmount();
    await tick();
    await tick();
    expect(asked).toHaveLength(1);
  });

  it("asks once per video, however often the level switches", async () => {
    answers.push({ state: "ready", waveform });
    const wanted = ref(true);
    const shown = host(ref("/v/a.mp4"), wanted);
    await flushPromises();
    wanted.value = false;
    await flushPromises();
    wanted.value = true;
    await flushPromises();
    expect(asked).toHaveLength(1);
    expect(shown.waveform()).toEqual(waveform);
  });
});
