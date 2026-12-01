import { describe, it, expect } from "vitest";
import { MAX_VIDEO_SIDE_PX, pickWebmType, VIDEO_FPS, videoEndMs, videoFrames, videoSize, WEBM_TYPES } from "../../../plugins/animateVector/videoFrames";
import { MAX_DURATION_S, MIN_DURATION_S } from "../../../plugins/animateVector/animation";

const STEP = 0.01;
const DURATIONS = Array.from({ length: Math.round(MAX_DURATION_S / STEP) - 9 }, (_unused, index) => Math.round((MIN_DURATION_S + index * STEP) * 100) / 100);
const FRAME_RATES = [1, 12, 24, 25, 30, 60];

// The properties every frame list must have, checked without an expect per frame so thousands of lists stay fast.
function framesHold(duration: number, fps: number): boolean {
  const frames = videoFrames(duration, fps);
  const times = frames.map((frame) => frame.t);
  const steps = times.slice(1).map((t, index) => t - (times[index] ?? 0));
  return (
    times[0] === 0 &&
    times.at(-1) === duration &&
    frames.length === Math.ceil(duration * fps - 1e-9) + 1 &&
    steps.every((step) => step > 0 && step <= 1 / fps + 1e-9) &&
    frames.every((frame) => Math.abs(frame.atMs - frame.t * 1000) < 1e-6)
  );
}

describe("videoFrames", () => {
  it("starts at 0, ends exactly at the duration, and steps 1 / fps between", () => {
    expect(videoFrames(2, 30)).toHaveLength(61);
    expect(videoFrames(2, 30).at(-1)).toEqual({ t: 2, atMs: 2000 });
    expect(videoFrames(1, 4)).toEqual([0, 0.25, 0.5, 0.75, 1].map((t) => ({ t, atMs: t * 1000 })));
  });

  it("ends with a shorter step when the duration is not a whole number of frames", () => {
    expect(videoFrames(0.5, 4).map((frame) => frame.t)).toEqual([0, 0.25, 0.5]);
    expect(videoFrames(0.6, 4).map((frame) => frame.t)).toEqual([0, 0.25, 0.5, 0.6]);
  });

  it("does not add a frame for floating-point dust (0.1 s at 30 fps is 3 intervals)", () => {
    expect(videoFrames(0.1, 30)).toHaveLength(4);
    expect(videoFrames(MIN_DURATION_S, VIDEO_FPS).at(-1)?.t).toBe(MIN_DURATION_S);
  });

  it("holds for every duration the document allows (to a hundredth) and every common frame rate", () => {
    const failures = DURATIONS.flatMap((duration) => FRAME_RATES.flatMap((fps) => (framesHold(duration, fps) ? [] : [`${duration}s at ${fps}fps`])));
    expect(failures).toEqual([]);
  });

  it("gives one frame at 0 for a duration or frame rate that is not positive and finite", () => {
    [0, -1, Number.NaN, Number.POSITIVE_INFINITY].forEach((bad) => {
      expect(videoFrames(bad, 30)).toEqual([{ t: 0, atMs: 0 }]);
      expect(videoFrames(2, bad)).toEqual([{ t: 0, atMs: 0 }]);
    });
  });
});

describe("videoEndMs", () => {
  it("holds the last frame for one frame interval", () => {
    expect(videoEndMs(videoFrames(2, 30), 30)).toBeCloseTo(2000 + 1000 / 30, 9);
    expect(videoEndMs(videoFrames(1, 4), 4)).toBe(1250);
  });

  it("is the last frame's moment without a usable frame rate, and 0 with no frames", () => {
    expect(videoEndMs([{ t: 1, atMs: 1000 }], 0)).toBe(1000);
    expect(videoEndMs([], 30)).toBeCloseTo(1000 / 30, 9);
    expect(videoEndMs([], Number.NaN)).toBe(0);
  });
});

describe("videoSize", () => {
  it("keeps a small drawing's size, rounded to even pixels", () => {
    expect(videoSize({ width: 640, height: 360 })).toEqual({ width: 640, height: 360 });
    expect(videoSize({ width: 101, height: 99 })).toEqual({ width: 102, height: 100 });
  });

  it("scales a large drawing so its longer side is at most the limit, keeping the aspect", () => {
    expect(videoSize({ width: 3840, height: 2160 })).toEqual({ width: 1920, height: 1080 });
    expect(videoSize({ width: 1000, height: 4000 })).toEqual({ width: 480, height: 1920 });
  });

  it("stays even, positive and within the limit for any size", () => {
    const sides = [1, 2, 3, 7, 99, 1919, 1920, 1921, 5000, 10_000].flatMap((width) =>
      [1, 5, 640, 1921, 9999].flatMap((height) => {
        const size = videoSize({ width, height });
        return [size.width, size.height];
      }),
    );
    expect(sides.filter((side) => side % 2 !== 0 || side < 2 || side > MAX_VIDEO_SIDE_PX)).toEqual([]);
  });

  it("gives the smallest size for a side that is not positive and finite", () => {
    expect(videoSize({ width: 0, height: 100 })).toEqual({ width: 2, height: 100 });
    expect(videoSize({ width: Number.NaN, height: Number.NaN })).toEqual({ width: 2, height: 2 });
  });
});

describe("pickWebmType", () => {
  it("takes the first type the browser supports, in order", () => {
    expect(pickWebmType(() => true)).toBe(WEBM_TYPES[0]);
    expect(pickWebmType((type) => type !== WEBM_TYPES[0])).toBe(WEBM_TYPES[1]);
    expect(pickWebmType((type) => type === "video/webm")).toBe("video/webm");
  });

  it("is null when none is supported", () => {
    expect(pickWebmType(() => false)).toBeNull();
  });
});
