import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref, type Ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import type { Clip } from "../../../plugins/editVideo/edit";
import type { CaptionsOutcome, RenderStatus } from "../../../plugins/editVideo/renderStatus";
import type { Render } from "../../../plugins/editVideo/useRender";
import type { CaptionsFixAnswer } from "../../../plugins/editVideo/captionsFix";

const statuses: (RenderStatus | Promise<RenderStatus>)[] = [];
const fixAnswers: CaptionsFixAnswer[] = [];
const calls: string[] = [];
vi.mock("../../../plugins/editVideo/renderClient", () => ({
  startRender: (videoPath: string) => {
    calls.push(`start ${videoPath}`);
    return Promise.resolve(statuses.shift() ?? { state: "idle" });
  },
  renderStatus: (videoPath: string) => {
    calls.push(`status ${videoPath}`);
    return Promise.resolve(statuses.shift() ?? { state: "idle" });
  },
  saveCaptionsFix: (request: { videoPath: string }) => {
    calls.push(`fix ${request.videoPath}`);
    return Promise.resolve(fixAnswers.shift() ?? { state: "refused", reason: "failed", error: "no answer queued" });
  },
  cancelRender: (videoPath: string) => {
    calls.push(`cancel ${videoPath}`);
    return Promise.resolve(statuses.shift() ?? { state: "idle" });
  },
}));
const { useRender } = await import("../../../plugins/editVideo/useRender");

const clipsA: Clip[] = [{ start: 0, end: 2, speed: 1 }];
const NO_TRANSCRIPT: CaptionsOutcome = { state: "noTranscript" };

function host(clips: Ref<Clip[]>) {
  const seen: { render: Render | null } = { render: null };
  const wrapper = mount(
    defineComponent({
      setup() {
        seen.render = useRender(
          () => "/v/a.mp4",
          () => clips.value,
        );
        return () => h("div");
      },
    }),
  );
  const render = () => {
    if (!seen.render) throw new Error("not mounted");
    return seen.render;
  };
  return { wrapper, render };
}

beforeEach(() => {
  vi.useFakeTimers();
  statuses.length = 0;
  fixAnswers.length = 0;
  calls.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

const tick = async () => {
  await vi.advanceTimersByTimeAsync(2000);
  await flushPromises();
};

describe("useRender", () => {
  it("asks once on opening, and stays quiet when nothing was rendered", async () => {
    const shown = host(ref(clipsA));
    await flushPromises();
    await tick();
    expect(calls).toEqual(["status /v/a.mp4"]);
    expect(shown.render().status.value).toBeNull();
  });

  it("follows a render it starts until it is done, then stops asking", async () => {
    statuses.push(
      { state: "idle" },
      { state: "rendering", clips: clipsA, step: "video" },
      { state: "rendering", clips: clipsA, step: "video" },
      { state: "done", outputPath: "/v/a.edited.mp4", clips: clipsA, captions: NO_TRANSCRIPT },
    );
    const shown = host(ref(clipsA));
    await flushPromises();
    void shown.render().start();
    await flushPromises();
    expect(shown.render().rendering.value).toBe(true);
    await tick();
    await tick();
    expect(shown.render().status.value).toEqual({ state: "done", outputPath: "/v/a.edited.mp4", clips: clipsA, captions: NO_TRANSCRIPT });
    await tick();
    expect(calls).toEqual(["status /v/a.mp4", "start /v/a.mp4", "status /v/a.mp4", "status /v/a.mp4"]);
  });

  it("finds a render started before the card opened, and follows it", async () => {
    statuses.push(
      { state: "rendering", clips: clipsA, step: "video" },
      { state: "done", outputPath: "/v/a.edited.mp4", clips: clipsA, captions: NO_TRANSCRIPT },
    );
    const shown = host(ref(clipsA));
    await flushPromises();
    expect(shown.render().rendering.value).toBe(true);
    await tick();
    expect(shown.render().status.value?.state).toBe("done");
  });

  it("says a finished file is of an earlier edit once the clips change", async () => {
    statuses.push({ state: "done", outputPath: "/v/a.edited.mp4", clips: clipsA, captions: NO_TRANSCRIPT });
    const clips = ref(clipsA);
    const shown = host(clips);
    await flushPromises();
    expect(shown.render().stale.value).toBe(false);
    clips.value = [{ start: 0, end: 1, speed: 1 }];
    expect(shown.render().stale.value).toBe(true);
  });

  it("does not start an edit it cannot render", async () => {
    const shown = host(ref([{ start: 0, end: 2, speed: 2 }]));
    await flushPromises();
    expect(shown.render().renderable.value).toEqual({ ok: false, reason: "speed" });
    await shown.render().start();
    expect(calls).toEqual(["status /v/a.mp4"]);
  });

  it("keeps a render it started when the status asked on opening answers after it, with what was true before", async () => {
    const held: { answer: (status: RenderStatus) => void } = { answer: () => undefined };
    statuses.push(new Promise<RenderStatus>((resolve) => (held.answer = resolve)), { state: "rendering", clips: clipsA, step: "video" });
    const shown = host(ref(clipsA));
    await flushPromises();
    void shown.render().start();
    await flushPromises();
    held.answer({ state: "done", outputPath: "/v/a.edited.mp4", clips: [], captions: NO_TRANSCRIPT });
    await flushPromises();
    expect(shown.render().status.value).toEqual({ state: "rendering", clips: clipsA, step: "video" });
    statuses.push({ state: "done", outputPath: "/v/a.edited.mp4", clips: clipsA, captions: NO_TRANSCRIPT });
    await tick();
    expect(shown.render().status.value).toEqual({ state: "done", outputPath: "/v/a.edited.mp4", clips: clipsA, captions: NO_TRANSCRIPT });
  });

  it("keeps asking when a poll's answer is overtaken by a cancel that says it is still rendering", async () => {
    const held: { answer: (status: RenderStatus) => void } = { answer: () => undefined };
    statuses.push({ state: "rendering", clips: clipsA, step: "video" }, new Promise<RenderStatus>((resolve) => (held.answer = resolve)), {
      state: "rendering",
      clips: clipsA,
      step: "video",
    });
    const shown = host(ref(clipsA));
    await flushPromises();
    await vi.advanceTimersByTimeAsync(2000);
    await shown.render().cancel();
    held.answer({ state: "rendering", clips: clipsA, step: "video" });
    await flushPromises();
    statuses.push({ state: "cancelled" });
    await tick();
    expect(shown.render().status.value).toEqual({ state: "cancelled" });
  });

  it("stops asking once the card goes away", async () => {
    statuses.push({ state: "rendering", clips: clipsA, step: "video" });
    const shown = host(ref(clipsA));
    await flushPromises();
    shown.wrapper.unmount();
    await tick();
    await tick();
    expect(calls).toEqual(["status /v/a.mp4"]);
  });

  it("asks the server to stop, and follows until it has", async () => {
    statuses.push({ state: "rendering", clips: clipsA, step: "video" }, { state: "rendering", clips: clipsA, step: "video" }, { state: "cancelled" });
    const shown = host(ref(clipsA));
    await flushPromises();
    await shown.render().cancel();
    await tick();
    expect(shown.render().status.value).toEqual({ state: "cancelled" });
    expect(calls.filter((call) => call.startsWith("cancel"))).toHaveLength(1);
  });

  it("saves a fix, then follows the burn it starts until the captions are done", async () => {
    statuses.push({ state: "done", outputPath: "/v/a.edited.mp4", clips: clipsA, captions: NO_TRANSCRIPT });
    const shown = host(ref(clipsA));
    await flushPromises();
    fixAnswers.push({ state: "saved", status: { state: "rendering", clips: clipsA, step: "captions" } });
    const burned: RenderStatus = {
      state: "done",
      outputPath: "/v/a.edited.mp4",
      clips: clipsA,
      captions: { state: "done", videoPath: "/v/c.mp4", srtPath: "/v/c.srt" },
    };
    statuses.push(burned);
    const fix = { madeFrom: "m", cues: ["hi"], telops: [], topics: [] };
    expect((await shown.render().fixCaptions(fix))?.state).toBe("saved");
    await flushPromises();
    expect(shown.render().status.value).toEqual({ state: "rendering", clips: clipsA, step: "captions" });
    await tick();
    expect(shown.render().status.value).toEqual(burned);
    expect(calls).toEqual(["status /v/a.mp4", "fix /v/a.mp4", "status /v/a.mp4"]);
  });

  it("answers a refusal without touching the status, and sends nothing while a render runs", async () => {
    const done: RenderStatus = { state: "done", outputPath: "/v/a.edited.mp4", clips: clipsA, captions: NO_TRANSCRIPT };
    statuses.push(done);
    const shown = host(ref(clipsA));
    await flushPromises();
    fixAnswers.push({ state: "refused", reason: "stale", error: "made again" });
    const fix = { madeFrom: "m", cues: [], telops: [], topics: [] };
    expect(await shown.render().fixCaptions(fix)).toEqual({ state: "refused", reason: "stale", error: "made again" });
    expect(shown.render().status.value).toEqual(done);
    shown.render().status.value = { state: "rendering", clips: clipsA, step: "video" };
    expect(await shown.render().fixCaptions(fix)).toBeNull();
    expect(calls.filter((call) => call.startsWith("fix"))).toHaveLength(1);
  });
});
