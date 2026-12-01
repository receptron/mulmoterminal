import { describe, it, expect, vi, afterEach } from "vitest";
import { readAnimation } from "../../../plugins/animateVector/animation";
import { frameAt } from "../../../plugins/animateVector/interpolate";
import { VIDEO_FPS, videoFrames } from "../../../plugins/animateVector/videoFrames";
import { recordFrames, recordWebm, VideoExportUnsupported, type Clock, type VideoSink } from "../../../plugins/animateVector/webmRecorder";
import { toSvg } from "../../../plugins/drawVector/svg";

const animationOf = (extra: Record<string, unknown> = {}) =>
  readAnimation({
    title: "Intro",
    duration: 0.2,
    objects: [{ kind: "rect", name: "box", width: 10, height: 10 }],
    tracks: [
      {
        name: "box",
        keyframes: [
          { t: 0, x: 0 },
          { t: 0.2, x: 100, easing: "ease-in" },
        ],
      },
    ],
    ...extra,
  }).animation;

// A clock that jumps straight to each moment it is asked to wait for, and a sink that writes down what happens.
function fakes(options: { failOn?: number } = {}) {
  const events: string[] = [];
  let nowMs = 500;
  const clock: Clock = {
    now: () => nowMs,
    waitUntil: async (ms) => {
      nowMs = Math.max(nowMs, ms);
      events.push(`wait ${Math.round(ms)}`);
    },
  };
  const shown: { svg: string; atMs: number }[] = [];
  const sink: VideoSink = {
    prepare: async (svg) => {
      if (options.failOn === shown.length) throw new Error("decode failed");
      events.push("prepare");
      return () => shown.push({ svg, atMs: nowMs });
    },
    finish: vi.fn(async () => new Blob(["video"], { type: "video/webm" })),
    abandon: vi.fn(),
  };
  return { events, clock, sink, shown };
}

describe("recordFrames", () => {
  it("shows every frame the interpolation draws, each at its own moment from the start, then finishes", async () => {
    const animation = animationOf();
    const { clock, sink, shown } = fakes();
    const video = await recordFrames(animation, sink, clock);
    const frames = videoFrames(animation.duration, VIDEO_FPS);
    expect(shown.map((frame) => frame.svg)).toEqual(frames.map((frame) => toSvg(frameAt(animation, frame.t))));
    expect(shown.map((frame) => frame.atMs)).toEqual(frames.map((frame) => 500 + frame.atMs));
    expect(await video.text()).toBe("video");
    expect(sink.finish).toHaveBeenCalledTimes(1);
    expect(sink.abandon).not.toHaveBeenCalled();
  });

  it("decodes each frame before waiting for its moment, and holds the last for one frame before finishing", async () => {
    const { events, clock, sink } = fakes();
    await recordFrames(animationOf({ duration: 0.1 }), sink, clock);
    expect(events).toEqual(["prepare", "wait 500", "prepare", "wait 533", "prepare", "wait 567", "prepare", "wait 600", "wait 633"]);
  });

  it("records the same frames whether or not the animation loops", async () => {
    const looping = fakes();
    const once = fakes();
    await recordFrames(animationOf({ loop: true }), looping.sink, looping.clock);
    await recordFrames(animationOf({ loop: false }), once.sink, once.clock);
    expect(once.shown).toEqual(looping.shown);
  });

  it("reports progress after each frame", async () => {
    const { clock, sink } = fakes();
    const onProgress = vi.fn();
    await recordFrames(animationOf({ duration: 0.1 }), sink, clock, { onProgress });
    expect(onProgress.mock.calls).toEqual([
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 4],
    ]);
  });

  it("abandons the sink and rejects with an AbortError when aborted mid-recording", async () => {
    const { clock, sink, shown } = fakes();
    const control = new AbortController();
    const onProgress = (done: number) => (done === 2 ? control.abort() : undefined);
    await expect(recordFrames(animationOf(), sink, clock, { signal: control.signal, onProgress })).rejects.toMatchObject({ name: "AbortError" });
    expect(shown).toHaveLength(2);
    expect(sink.abandon).toHaveBeenCalledTimes(1);
    expect(sink.finish).not.toHaveBeenCalled();
  });

  it("starts nothing when already aborted", async () => {
    const { clock, sink, shown } = fakes();
    const control = new AbortController();
    control.abort();
    await expect(recordFrames(animationOf(), sink, clock, { signal: control.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(shown).toHaveLength(0);
    expect(sink.abandon).toHaveBeenCalledTimes(1);
  });

  it("abandons the sink and passes the error on when a frame fails to decode", async () => {
    const { clock, sink } = fakes({ failOn: 3 });
    await expect(recordFrames(animationOf(), sink, clock)).rejects.toThrow("decode failed");
    expect(sink.abandon).toHaveBeenCalledTimes(1);
    expect(sink.finish).not.toHaveBeenCalled();
  });
});

describe("recordWebm", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("is unsupported where there is no MediaRecorder", async () => {
    vi.stubGlobal("MediaRecorder", undefined);
    await expect(recordWebm(animationOf())).rejects.toBeInstanceOf(VideoExportUnsupported);
  });

  it("is unsupported where MediaRecorder records no WebM type", async () => {
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => false });
    await expect(recordWebm(animationOf())).rejects.toBeInstanceOf(VideoExportUnsupported);
  });

  it("is unsupported where a canvas cannot be drawn on or captured", async () => {
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    await expect(recordWebm(animationOf())).rejects.toBeInstanceOf(VideoExportUnsupported);
  });
});
