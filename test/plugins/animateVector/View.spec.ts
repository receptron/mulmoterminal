import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import type { ToolResultComplete } from "gui-chat-protocol";
import { buildAnimateResult } from "../../../plugins/animateVector/execute";
import { loseCapture } from "../loseCapture";

vi.mock("../../../plugins/retouchPhoto/download", () => ({ download: vi.fn() }));
const { download } = await import("../../../plugins/retouchPhoto/download");
vi.mock("../../../plugins/animateVector/webmRecorder", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../plugins/animateVector/webmRecorder")>()),
  recordWebm: vi.fn(),
}));
const { recordWebm, VideoExportUnsupported } = await import("../../../plugins/animateVector/webmRecorder");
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
  vi.mocked(recordWebm).mockReset();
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

const mountCard = (selectedResult: ToolResultComplete = result(), sendTextMessage = vi.fn(() => true)) =>
  mount(View, { props: { selectedResult, sendTextMessage } });
const keptAnimation = (wrapper: ReturnType<typeof mountCard>) => {
  const update = wrapper.emitted("updateResult")?.at(-1)?.[0];
  const viewState = update && typeof update === "object" && "viewState" in update ? update.viewState : undefined;
  return viewState && typeof viewState === "object" && "animation" in viewState ? viewState.animation : undefined;
};

const timeLabel = (wrapper: ReturnType<typeof mountCard>) => wrapper.get('[data-testid="animate-time-label"]').text();

describe("animateVector card", () => {
  // The title area stays (it lays out the toolbar) but holds nothing for an untitled animation.
  it("shows no title for an untitled animation", () => {
    const untitled = mountCard(result({ title: undefined })).get('[data-testid="animate-title"]');
    expect(untitled.text()).toBe("");
    expect(untitled.attributes("title")).toBeUndefined();
    expect(mountCard().get('[data-testid="animate-title"]').text()).toContain("Intro");
  });

  it("plays from the start, showing the frame at the play head, and loops", async () => {
    const wrapper = mountCard();
    const first = wrapper.get('[data-testid="animate-preview"]').attributes("src");
    await advanceTo(500);
    expect(timeLabel(wrapper)).toBe("0.50 s of 2 s");
    expect(wrapper.get('[data-testid="animate-preview"]').attributes("src")).not.toBe(first);
    await advanceTo(2500);
    expect(timeLabel(wrapper)).toBe("0.50 s of 2 s");
  });

  it("stops at the end when it does not loop, and starts over on play", async () => {
    const wrapper = mountCard(result({ loop: false }));
    await advanceTo(2500);
    expect(timeLabel(wrapper)).toBe("2.00 s of 2 s");
    expect(frames).toHaveLength(0);
    await wrapper.get('[data-testid="animate-play"]').trigger("click");
    await advanceTo(3000);
    expect(timeLabel(wrapper)).toBe("0.50 s of 2 s");
  });

  it("pauses, and the time slider shows the frame it points at", async () => {
    const wrapper = mountCard();
    await wrapper.get('[data-testid="animate-play"]').trigger("click");
    await wrapper.get("#animate-time").setValue("1.25");
    await advanceTo(9000);
    expect(timeLabel(wrapper)).toBe("1.25 s of 2 s");
  });

  it("stops playing when the time slider is moved while it plays, holding the frame it points at", async () => {
    const wrapper = mountCard();
    await advanceTo(300);
    await wrapper.get("#animate-time").setValue("1.5");
    await advanceTo(9000);
    expect(timeLabel(wrapper)).toBe("1.50 s of 2 s");
  });

  it("saves the animated SVG, looping as the card is set, and the frame at the play head", async () => {
    const wrapper = mountCard();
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

  describe("video export", () => {
    // A recording the test finishes: it reports progress, then resolves or rejects when told.
    function pendingRecording() {
      const control: { finish: (video: Blob) => void; fail: (error: unknown) => void; signal: AbortSignal | undefined } = {
        finish: () => {},
        fail: () => {},
        signal: undefined,
      };
      vi.mocked(recordWebm).mockImplementation(
        (_animation, options = {}) =>
          new Promise<Blob>((resolve, reject) => {
            control.signal = options.signal;
            options.onProgress?.(1, 4);
            control.finish = resolve;
            control.fail = reject;
          }),
      );
      return control;
    }
    const videoButton = (wrapper: ReturnType<typeof mountCard>) => wrapper.get('[data-testid="animate-save-video"]');

    it("records, shows progress with the button disabled, then hands the video over as a download", async () => {
      const recording = pendingRecording();
      const wrapper = mountCard();
      await videoButton(wrapper).trigger("click");
      expect(videoButton(wrapper).attributes("disabled")).toBeDefined();
      expect(videoButton(wrapper).text()).toBe("movieRecording the video: 25%");
      await videoButton(wrapper).trigger("click");
      expect(recordWebm).toHaveBeenCalledTimes(1);
      const video = new Blob(["webm"], { type: "video/webm" });
      recording.finish(video);
      await flushPromises();
      expect(download).toHaveBeenCalledWith(video, "Intro.webm");
      expect(videoButton(wrapper).attributes("disabled")).toBeUndefined();
      expect(videoButton(wrapper).text()).toBe("movieSave as video (WebM)");
      expect(wrapper.find('[data-testid="animate-video-problem"]').exists()).toBe(false);
    });

    it("records the animation the card shows, as the user edited it", async () => {
      pendingRecording();
      const wrapper = mountCard(result({ duration: 1.5 }));
      await videoButton(wrapper).trigger("click");
      expect(vi.mocked(recordWebm).mock.calls[0]?.[0].duration).toBe(1.5);
    });

    it("says so in the card's language when the browser cannot record WebM", async () => {
      const recording = pendingRecording();
      const wrapper = mountCard();
      await videoButton(wrapper).trigger("click");
      recording.fail(new VideoExportUnsupported("no WebM"));
      await flushPromises();
      expect(wrapper.get('[data-testid="animate-video-problem"]').text()).toBe("This browser cannot record a WebM video. Try Chrome, Edge or Firefox.");
      expect(download).not.toHaveBeenCalled();
      expect(videoButton(wrapper).attributes("disabled")).toBeUndefined();
    });

    it("says the recording failed for any other error, and clears that on the next try", async () => {
      const recording = pendingRecording();
      const wrapper = mountCard();
      await videoButton(wrapper).trigger("click");
      recording.fail(new Error("recorder failed"));
      await flushPromises();
      expect(wrapper.get('[data-testid="animate-video-problem"]').text()).toBe("The video could not be recorded.");
      await videoButton(wrapper).trigger("click");
      expect(wrapper.find('[data-testid="animate-video-problem"]').exists()).toBe(false);
    });

    it("makes no download when the recording resolves after the card has gone away", async () => {
      const recording = pendingRecording();
      const wrapper = mountCard();
      await videoButton(wrapper).trigger("click");
      wrapper.unmount();
      recording.finish(new Blob(["webm"], { type: "video/webm" }));
      await flushPromises();
      expect(download).not.toHaveBeenCalled();
    });

    it("aborts the recording when the card goes away, making no download", async () => {
      const recording = pendingRecording();
      const wrapper = mountCard();
      await videoButton(wrapper).trigger("click");
      expect(recording.signal?.aborted).toBe(false);
      wrapper.unmount();
      expect(recording.signal?.aborted).toBe(true);
      recording.fail(new DOMException("cancelled", "AbortError"));
      await flushPromises();
      expect(download).not.toHaveBeenCalled();
    });
  });

  it("draws nothing for data that is not an animation", () => {
    expect(mountCard({ toolName: "animateVector", uuid: "u1", message: "", data: { duration: "x" } }).html()).toBe("<!--v-if-->");
  });

  describe("editing the timing", () => {
    beforeEach(() => {
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 200, height: 20 }));
      Object.defineProperty(Element.prototype, "setPointerCapture", { value: vi.fn(), configurable: true });
    });

    it("scrubs the play head along the ruler, which stops playback", async () => {
      const wrapper = mountCard();
      await wrapper.get('[data-testid="animate-ruler"]').trigger("pointerdown", { clientX: 50, pointerId: 1 });
      await wrapper.get('[data-testid="animate-ruler"]').trigger("pointermove", { clientX: 100, pointerId: 1 });
      await advanceTo(9000);
      expect(timeLabel(wrapper)).toBe("1.00 s of 2 s");
    });

    it("drags a keyframe in time, keeping it on release, and adds one at the play head for a picked object", async () => {
      const wrapper = mountCard();
      await wrapper.get('[data-testid="animate-key-box-1"]').trigger("pointerdown", { clientX: 200, pointerId: 1 });
      await wrapper.get('[data-testid="animate-ruler"]').trigger("pointermove", { clientX: 150, pointerId: 1 });
      expect(wrapper.emitted("updateResult")).toBeUndefined();
      await wrapper.get('[data-testid="animate-ruler"]').trigger("pointerup", { pointerId: 1 });
      expect(keptAnimation(wrapper)).toMatchObject({ tracks: [{ name: "box", keyframes: [{ t: 0 }, { t: 1.5, x: 100 }] }] });
      await wrapper.get("#animate-time").setValue("0.75");
      await wrapper.get('[data-testid="animate-row-box"]').trigger("click");
      await wrapper.get('[data-testid="animate-add-keyframe"]').trigger("click");
      expect(keptAnimation(wrapper)).toMatchObject({ tracks: [{ keyframes: [{ t: 0 }, { t: 0.75, x: 50 }, { t: 1.5 }] }] });
    });

    it("changes a keyframe's easing and time from its controls, deletes it, and sends or resets the whole", async () => {
      const sendTextMessage = vi.fn(() => true);
      const wrapper = mountCard(result(), sendTextMessage);
      await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerdown", { clientX: 0, pointerId: 1 });
      await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerup", { pointerId: 1 });
      await wrapper.get("#animate-key-easing").setValue("ease-in");
      expect(keptAnimation(wrapper)).toMatchObject({ tracks: [{ keyframes: [{ t: 0, easing: "ease-in" }, {}] }] });
      await wrapper.get("#animate-key-time").setValue("0.5");
      expect(keptAnimation(wrapper)).toMatchObject({ tracks: [{ keyframes: [{ t: 0.5 }, { t: 2 }] }] });
      await wrapper.get('[data-testid="animate-remove-keyframe"]').trigger("click");
      expect(keptAnimation(wrapper)).toMatchObject({ tracks: [{ keyframes: [{ t: 2 }] }] });
      await wrapper.get('[data-testid="animate-send"]').trigger("click");
      expect(sendTextMessage).toHaveBeenCalledWith(expect.stringContaining('"keyframes":[{"t":2'));
      await wrapper.get('[data-testid="animate-reset"]').trigger("click");
      expect(keptAnimation(wrapper)).toMatchObject({ tracks: [{ keyframes: [{ t: 0 }, { t: 2 }] }] });
    });

    it("puts a keyframe back, and keeps that, when the browser cancels its drag", async () => {
      const wrapper = mountCard();
      await wrapper.get('[data-testid="animate-key-box-1"]').trigger("pointerdown", { clientX: 200, pointerId: 1 });
      await wrapper.get('[data-testid="animate-ruler"]').trigger("pointermove", { clientX: 100, pointerId: 1 });
      expect(wrapper.get('[data-testid="animate-key-box-1"]').attributes("style")).toContain("left: 50%");
      await wrapper.get('[data-testid="animate-ruler"]').trigger("pointercancel", { pointerId: 1 });
      expect(keptAnimation(wrapper)).toMatchObject({ tracks: [{ keyframes: [{ t: 0 }, { t: 2, x: 100 }] }] });
      expect(wrapper.get('[data-testid="animate-key-box-1"]').attributes("style")).toContain("left: 100%");
    });

    it("keeps the moved keyframe selected when it passes another", async () => {
      const wrapper = mountCard(
        result({
          tracks: [
            {
              name: "box",
              keyframes: [
                { t: 0, x: 0 },
                { t: 1, x: 50 },
                { t: 2, x: 100 },
              ],
            },
          ],
        }),
      );
      await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerdown", { clientX: 0, pointerId: 1 });
      await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerup", { pointerId: 1 });
      await wrapper.get("#animate-key-time").setValue("1.5");
      expect(wrapper.get('[data-testid="animate-key-box-1"]').attributes("aria-pressed")).toBe("true");
      expect(wrapper.get("#animate-key-time").element).toHaveProperty("value", "1.5");
    });

    it("lets one pointer own a gesture: a second neither scrubs nor picks a keyframe", async () => {
      const wrapper = mountCard();
      await wrapper.get('[data-testid="animate-key-box-1"]').trigger("pointerdown", { clientX: 200, pointerId: 1 });
      await wrapper.get('[data-testid="animate-ruler"]').trigger("pointerdown", { clientX: 50, pointerId: 2 });
      await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerdown", { clientX: 0, pointerId: 3 });
      expect(timeLabel(wrapper)).not.toBe("0.50 s of 2 s");
      expect(wrapper.get('[data-testid="animate-key-box-1"]').attributes("aria-pressed")).toBe("true");
      expect(wrapper.get('[data-testid="animate-key-box-0"]').attributes("aria-pressed")).toBe("false");
    });

    it("ends a keyframe drag or a scrub whose capture is lost with no release, keeping it, and takes the next gesture", async () => {
      const wrapper = mountCard();
      const ruler = wrapper.get('[data-testid="animate-ruler"]');
      const mark = wrapper.get('[data-testid="animate-key-box-1"]');
      await mark.trigger("pointerdown", { clientX: 200, pointerId: 1 });
      await ruler.trigger("pointermove", { clientX: 150, pointerId: 1 });
      await loseCapture(mark.element, 1);
      expect(keptAnimation(wrapper)).toMatchObject({ tracks: [{ keyframes: [{ t: 0 }, { t: 1.5, x: 100 }] }] });
      await ruler.trigger("pointerdown", { clientX: 50, pointerId: 2 });
      await ruler.trigger("pointermove", { clientX: 100, pointerId: 2 });
      await advanceTo(9000);
      expect(timeLabel(wrapper)).toBe("1.00 s of 2 s");
      await loseCapture(ruler.element, 2);
      await wrapper.get('[data-testid="animate-key-box-0"]').trigger("pointerdown", { clientX: 0, pointerId: 3 });
      expect(wrapper.get('[data-testid="animate-key-box-0"]').attributes("aria-pressed")).toBe("true");
    });

    it("keeps focus on a keyframe moved past its neighbour with the arrow keys, so the next key moves it again", async () => {
      const wrapper = mount(View, {
        props: {
          selectedResult: result({
            tracks: [
              {
                name: "box",
                keyframes: [
                  { t: 0, x: 0 },
                  { t: 0.1, x: 50 },
                  { t: 2, x: 100 },
                ],
              },
            ],
          }),
          sendTextMessage: vi.fn(() => true),
        },
        attachTo: document.body,
      });
      const first = wrapper.get('[data-testid="animate-key-box-0"]');
      (first.element instanceof HTMLElement ? first.element : null)?.focus();
      await first.trigger("keydown", { key: "ArrowRight", shiftKey: true });
      await flushPromises();
      expect(document.activeElement).toBe(wrapper.get('[data-testid="animate-key-box-1"]').element);
      await wrapper.get('[data-testid="animate-key-box-1"]').trigger("keydown", { key: "ArrowRight" });
      await flushPromises();
      expect(keptAnimation(wrapper)).toMatchObject({ tracks: [{ keyframes: [{ t: 0.1 }, { t: 1.1, x: 0 }, { t: 2 }] }] });
      wrapper.unmount();
    });

    it("follows the keyframe with focus whatever the object is called", async () => {
      const name = 'box "1" [a]';
      const wrapper = mount(View, {
        props: {
          selectedResult: result({
            objects: [{ kind: "rect", name, width: 10, height: 10 }],
            tracks: [
              {
                name,
                keyframes: [
                  { t: 0, x: 0 },
                  { t: 0.1, x: 50 },
                ],
              },
            ],
          }),
          sendTextMessage: vi.fn(() => true),
        },
        attachTo: document.body,
      });
      const marks = () => wrapper.findAll('[data-testid^="animate-key-"]');
      await marks()[0]?.trigger("keydown", { key: "ArrowRight", shiftKey: true });
      await flushPromises();
      expect(document.activeElement).toBe(marks()[1]?.element);
      wrapper.unmount();
    });

    it("moves the play head from the keyboard on the ruler", async () => {
      const wrapper = mountCard();
      const ruler = wrapper.get('[data-testid="animate-ruler"]');
      expect(ruler.attributes("tabindex")).toBe("0");
      await ruler.trigger("keydown", { key: "End" });
      expect(timeLabel(wrapper)).toBe("2.00 s of 2 s");
      await ruler.trigger("keydown", { key: "ArrowLeft", shiftKey: true });
      expect(timeLabel(wrapper)).toBe("1.00 s of 2 s");
      await ruler.trigger("keydown", { key: "ArrowRight" });
      expect(timeLabel(wrapper)).toBe("1.10 s of 2 s");
      await ruler.trigger("keydown", { key: "Home" });
      expect(timeLabel(wrapper)).toBe("0.00 s of 2 s");
    });

    it("shows the user's animation from viewState", () => {
      const { data } = buildAnimateResult({ ...args, tracks: [{ name: "box", keyframes: [{ t: 1, x: 7 }] }] });
      const wrapper = mountCard({ ...result(), viewState: { animation: data } });
      expect(wrapper.find('[data-testid="animate-key-box-1"]').exists()).toBe(false);
      expect(wrapper.find('[data-testid="animate-key-box-0"]').attributes("style")).toContain("left: 50%");
    });
  });
});
