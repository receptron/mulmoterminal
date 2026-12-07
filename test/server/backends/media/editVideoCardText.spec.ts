// @vitest-environment node
import { describe, expect, it } from "vitest";
import { videoSizeFrom } from "../../../../server/backends/media/editVideoCardText";

describe("videoSizeFrom", () => {
  it("reads the first video stream's size from ffprobe's JSON", () => {
    expect(videoSizeFrom({ streams: [{ width: 1920, height: 1080 }] })).toEqual({ width: 1920, height: 1080 });
    expect(
      videoSizeFrom({
        streams: [
          { width: 1080, height: 1920 },
          { width: 1, height: 1 },
        ],
      }),
    ).toEqual({ width: 1080, height: 1920 });
  });

  it.each([
    ["no answer", null],
    ["no streams", {}],
    ["an empty stream list", { streams: [] }],
    ["streams that are not a list", { streams: { width: 1, height: 1 } }],
    ["a stream with no size", { streams: [{}] }],
    ["a size that is a string", { streams: [{ width: "1920", height: 1080 }] }],
    ["a zero size", { streams: [{ width: 0, height: 1080 }] }],
    ["a fractional size", { streams: [{ width: 1920.5, height: 1080 }] }],
    ["a negative size", { streams: [{ width: 1920, height: -1 }] }],
  ])("finds no size in %s", (_name, probe) => {
    expect(videoSizeFrom(probe)).toBeNull();
  });
});
