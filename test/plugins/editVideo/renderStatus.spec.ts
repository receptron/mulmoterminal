import { describe, expect, it } from "vitest";
import { isCaptionsOutcome, isRenderStatus } from "../../../plugins/editVideo/renderStatus";

const clips = [{ start: 0, end: 1, speed: 1 }];
const captions = { state: "done", videoPath: "/v/talk.edited.captioned.mp4", srtPath: "/v/talk.edited.srt" };

describe("isRenderStatus", () => {
  it.each([
    { state: "idle" },
    { state: "rendering", clips, step: "video" },
    { state: "rendering", clips, step: "captions" },
    { state: "done", outputPath: "/v/talk.edited.mp4", clips, captions },
    { state: "done", outputPath: "/v/talk.edited.mp4", clips, captions: { state: "noTranscript" } },
    { state: "failed", error: "no audio" },
    { state: "cancelled" },
    { state: "unavailable", missing: ["ffmpeg"] },
  ])("takes %o", (status) => {
    expect(isRenderStatus(status)).toBe(true);
  });

  it.each([
    null,
    { state: "done", clips, captions },
    { state: "done", outputPath: "/v/a.mp4", clips: [{ start: "0", end: 1, speed: 1 }], captions },
    { state: "done", outputPath: "/v/a.mp4", clips },
    { state: "done", outputPath: "/v/a.mp4", clips, captions: { state: "done", videoPath: "/v/a.captioned.mp4" } },
    { state: "rendering", clips },
    { state: "rendering", clips, step: "thumbnail" },
    { state: "rendering" },
    { state: "failed" },
    { state: "unavailable", missing: [1] },
    { state: "paused" },
  ])("refuses %o", (status) => {
    expect(isRenderStatus(status)).toBe(false);
  });
});

describe("isCaptionsOutcome", () => {
  it.each([captions, { state: "noTranscript" }, { state: "unavailable", missing: ["claude"] }, { state: "failed", error: "x" }, { state: "cancelled" }])(
    "takes %o",
    (outcome) => {
      expect(isCaptionsOutcome(outcome)).toBe(true);
    },
  );

  it.each([null, "done", { state: "done", srtPath: "/v/a.srt" }, { state: "unavailable" }, { state: "failed", error: 1 }, { state: "skipped" }])(
    "refuses %o",
    (outcome) => {
      expect(isCaptionsOutcome(outcome)).toBe(false);
    },
  );
});
