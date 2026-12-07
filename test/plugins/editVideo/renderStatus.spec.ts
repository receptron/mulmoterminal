import { describe, expect, it } from "vitest";
import { isRenderStatus } from "../../../plugins/editVideo/renderStatus";

const clips = [{ start: 0, end: 1, speed: 1 }];

describe("isRenderStatus", () => {
  it.each([
    { state: "idle" },
    { state: "rendering", clips },
    { state: "done", outputPath: "/v/talk.edited.mp4", clips },
    { state: "failed", error: "no audio" },
    { state: "cancelled" },
    { state: "unavailable", missing: ["ffmpeg"] },
  ])("takes %o", (status) => {
    expect(isRenderStatus(status)).toBe(true);
  });

  it.each([
    null,
    { state: "done", clips },
    { state: "done", outputPath: "/v/a.mp4", clips: [{ start: "0", end: 1, speed: 1 }] },
    { state: "rendering" },
    { state: "failed" },
    { state: "unavailable", missing: [1] },
    { state: "paused" },
  ])("refuses %o", (status) => {
    expect(isRenderStatus(status)).toBe(false);
  });
});
