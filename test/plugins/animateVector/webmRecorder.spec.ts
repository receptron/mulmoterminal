import { describe, it, expect, vi, afterEach, type Mock } from "vitest";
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

// Lets every pending promise the fakes resolve at once run to where the recording next waits.
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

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

  it("starts decoding the next frame before waiting for this one's moment, and holds the last for one frame", async () => {
    const { events, clock, sink } = fakes();
    await recordFrames(animationOf({ duration: 0.1 }), sink, clock);
    expect(events).toEqual(["prepare", "prepare", "wait 500", "prepare", "wait 533", "prepare", "wait 567", "wait 600", "wait 633"]);
  });

  it("keeps frames on their moments when one decode takes longer than a frame, since it overlaps the wait", async () => {
    vi.useFakeTimers();
    try {
      const slowFrame = 3;
      const slowDecodeMs = 60;
      const shownAtMs: number[] = [];
      const clock: Clock = { now: () => Date.now(), waitUntil: (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms - Date.now()))) };
      const prepared: number[] = [];
      const sink: VideoSink = {
        prepare: () => {
          const delayMs = prepared.length === slowFrame ? slowDecodeMs : 0;
          prepared.push(delayMs);
          return new Promise((resolve) => setTimeout(() => resolve(() => shownAtMs.push(Date.now() - started)), delayMs));
        },
        finish: async () => new Blob(),
        abandon: vi.fn(),
      };
      const started = Date.now();
      const recording = recordFrames(animationOf(), sink, clock);
      await vi.runAllTimersAsync();
      await recording;
      const expected = videoFrames(animationOf().duration, VIDEO_FPS).map((frame) => frame.atMs);
      expect(shownAtMs).toHaveLength(expected.length);
      shownAtMs.forEach((at, index) => expect(Math.abs(at - (expected[index] ?? 0))).toBeLessThanOrEqual(1));
    } finally {
      vi.useRealTimers();
    }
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
    expect(sink.abandon).toHaveBeenCalled();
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

  it("abandons the sink when finishing fails, so nothing is left running", async () => {
    const { clock, sink } = fakes();
    vi.mocked(sink.finish).mockRejectedValue(new Error("the recorder failed"));
    await expect(recordFrames(animationOf(), sink, clock)).rejects.toThrow("the recorder failed");
    expect(sink.abandon).toHaveBeenCalledTimes(1);
  });

  it("abandons the sink at once when aborted while a frame's decode never finishes", async () => {
    const { clock, sink } = fakes();
    sink.prepare = () => new Promise(() => undefined);
    const control = new AbortController();
    const recording = recordFrames(animationOf(), sink, clock, { signal: control.signal });
    await settled();
    expect(sink.abandon).not.toHaveBeenCalled();
    control.abort();
    expect(sink.abandon).toHaveBeenCalled();
    await expect(recording).rejects.toMatchObject({ name: "AbortError" });
  });

  it("abandons the sink at once and gives no video when aborted while finishing never ends", async () => {
    const { clock, sink } = fakes();
    vi.mocked(sink.finish).mockReturnValue(new Promise(() => undefined));
    const control = new AbortController();
    const recording = recordFrames(animationOf(), sink, clock, { signal: control.signal });
    await settled();
    expect(sink.finish).toHaveBeenCalled();
    control.abort();
    expect(sink.abandon).toHaveBeenCalled();
    await expect(recording).rejects.toMatchObject({ name: "AbortError" });
  });

  it("stops listening for an abort once the video is finished", async () => {
    const { clock, sink } = fakes();
    const control = new AbortController();
    await recordFrames(animationOf(), sink, clock, { signal: control.signal });
    control.abort();
    expect(sink.abandon).not.toHaveBeenCalled();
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

  /** Runs `body` with a canvas, a capture stream of one track and an image decode a browser would give. */
  async function withBrowserSink(
    recorder: unknown,
    body: (track: { requestFrame: Mock; stop: Mock }, context: { fillRect: Mock; drawImage: Mock; fillStyle: string }) => Promise<void>,
  ) {
    const track = { requestFrame: vi.fn(), stop: vi.fn() };
    const context = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: "" };
    vi.stubGlobal("MediaRecorder", recorder);
    const getContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext");
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      configurable: true,
      value: () => context,
    });
    Object.defineProperty(HTMLCanvasElement.prototype, "captureStream", {
      configurable: true,
      value: () => ({ getTracks: () => [track], getVideoTracks: () => [track] }),
    });
    Object.defineProperty(HTMLImageElement.prototype, "decode", { configurable: true, value: async () => undefined });
    try {
      await body(track, context);
    } finally {
      if (getContext) Object.defineProperty(HTMLCanvasElement.prototype, "getContext", getContext);
      Reflect.deleteProperty(HTMLCanvasElement.prototype, "captureStream");
      Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
    }
  }

  it("records every frame onto a white canvas and returns the chunks the recorder handed over", async () => {
    const chunkSizes = [3, 5];
    // A recorder that hands over its data in two chunks as it stops, the last one just before "stop".
    const options: unknown[] = [];
    class WorkingRecorder extends EventTarget {
      static readonly isTypeSupported = (type: string) => type === "video/webm;codecs=vp8";
      state = "recording";
      constructor(_stream: unknown, given: unknown) {
        super();
        options.push(given);
      }
      start() {}
      stop() {
        this.state = "inactive";
        chunkSizes.forEach((size) => this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob(["x".repeat(size)]) })));
        this.dispatchEvent(new Event("stop"));
      }
    }
    await withBrowserSink(WorkingRecorder, async (track, context) => {
      const video = await recordWebm(animationOf({ duration: 0.1 }), {}, fakes().clock);
      expect(video.type).toBe("video/webm");
      expect(video.size).toBe(chunkSizes.reduce((sum, size) => sum + size, 0));
      expect(track.requestFrame).toHaveBeenCalledTimes(4);
      expect(context.drawImage).toHaveBeenCalledTimes(4);
      expect(context.fillRect).toHaveBeenCalledTimes(4);
      expect(context.fillStyle).toBe("#ffffff");
      expect(track.stop).toHaveBeenCalled();
      expect(options).toEqual([{ mimeType: "video/webm;codecs=vp8" }]);
    });
  });

  it("is unsupported, with the tracks stopped, where a captured track cannot be pushed frames", async () => {
    class UnusedRecorder extends EventTarget {
      static readonly isTypeSupported = () => true;
    }
    await withBrowserSink(UnusedRecorder, async (track) => {
      Reflect.deleteProperty(track, "requestFrame");
      await expect(recordWebm(animationOf({ duration: 0.1 }), {}, fakes().clock)).rejects.toBeInstanceOf(VideoExportUnsupported);
      expect(track.stop).toHaveBeenCalled();
    });
  });

  it("stops the stream's tracks when the recorder fails while finishing", async () => {
    // A recorder that fails as it stops, as a browser's does when encoding breaks.
    class FailingRecorder extends EventTarget {
      static readonly isTypeSupported = () => true;
      state = "recording";
      start() {}
      stop() {
        this.state = "inactive";
        this.dispatchEvent(new Event("error"));
      }
    }
    await withBrowserSink(FailingRecorder, async (track) => {
      const { clock } = fakes();
      await expect(recordWebm(animationOf({ duration: 0.1 }), {}, clock)).rejects.toThrow("recorder failed");
      expect(track.stop).toHaveBeenCalled();
      expect(track.requestFrame).toHaveBeenCalledTimes(4);
    });
  });

  it("stops the stream's tracks at once when aborted while the recorder never reports its stop", async () => {
    // A recorder whose final event never comes.
    class SilentRecorder extends EventTarget {
      static readonly isTypeSupported = () => true;
      state = "recording";
      start() {}
      stop() {
        this.state = "inactive";
      }
    }
    await withBrowserSink(SilentRecorder, async (track) => {
      const control = new AbortController();
      const recording = recordWebm(animationOf({ duration: 0.1 }), { signal: control.signal }, fakes().clock);
      await settled();
      expect(track.requestFrame).toHaveBeenCalledTimes(4);
      expect(track.stop).not.toHaveBeenCalled();
      control.abort();
      expect(track.stop).toHaveBeenCalled();
      await expect(recording).rejects.toMatchObject({ name: "AbortError" });
    });
  });

  it("stops the stream's tracks when the browser refuses to build the recorder", async () => {
    class RefusedRecorder extends EventTarget {
      static readonly isTypeSupported = () => true;
      constructor() {
        super();
        throw new Error("NotSupportedError");
      }
    }
    await withBrowserSink(RefusedRecorder, async (track) => {
      await expect(recordWebm(animationOf({ duration: 0.1 }), {}, fakes().clock)).rejects.toThrow("NotSupportedError");
      expect(track.stop).toHaveBeenCalled();
      expect(track.requestFrame).not.toHaveBeenCalled();
    });
  });

  it("stops the stream's tracks when the recorder will not start", async () => {
    class UnstartableRecorder extends EventTarget {
      static readonly isTypeSupported = () => true;
      start() {
        throw new Error("InvalidStateError");
      }
    }
    await withBrowserSink(UnstartableRecorder, async (track) => {
      await expect(recordWebm(animationOf({ duration: 0.1 }), {}, fakes().clock)).rejects.toThrow("InvalidStateError");
      expect(track.stop).toHaveBeenCalled();
    });
  });

  it("is unsupported where the type probe itself throws", async () => {
    vi.stubGlobal("MediaRecorder", {
      isTypeSupported: () => {
        throw new Error("not implemented");
      },
    });
    await expect(recordWebm(animationOf())).rejects.toBeInstanceOf(VideoExportUnsupported);
  });

  it("is unsupported, with the tracks never started, where the canvas refuses to be captured", async () => {
    class UnusedRecorder extends EventTarget {
      static readonly isTypeSupported = () => true;
    }
    await withBrowserSink(UnusedRecorder, async (track) => {
      Object.defineProperty(HTMLCanvasElement.prototype, "captureStream", {
        configurable: true,
        value: () => {
          throw new Error("NotSupportedError");
        },
      });
      await expect(recordWebm(animationOf({ duration: 0.1 }), {}, fakes().clock)).rejects.toBeInstanceOf(VideoExportUnsupported);
      expect(track.requestFrame).not.toHaveBeenCalled();
    });
  });

  it("is unsupported where a canvas cannot be drawn on or captured", async () => {
    vi.stubGlobal("MediaRecorder", { isTypeSupported: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    await expect(recordWebm(animationOf())).rejects.toBeInstanceOf(VideoExportUnsupported);
  });
});
