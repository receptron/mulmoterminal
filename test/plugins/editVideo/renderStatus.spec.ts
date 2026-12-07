import { describe, expect, it } from "vitest";
import { MAX_TEXT_LENGTH } from "../../../plugins/editVideo/edit";
import { isCaptionsOutcome, isRenderStatus } from "../../../plugins/editVideo/renderStatus";

const clips = [{ start: 0, end: 1, speed: 1 }];
const texts = [{ text: "Hello", start: 0, end: 1, position: "middle" }];
const text = texts[0];
const captions = { state: "done", videoPath: "/v/talk.edited.captioned.mp4", srtPath: "/v/talk.edited.srt" };

describe("isRenderStatus", () => {
  it.each([
    { state: "idle" },
    { state: "rendering", clips, texts, step: "video" },
    { state: "rendering", clips, texts, step: "captions" },
    { state: "done", outputPath: "/v/talk.edited.mp4", clips, texts, captions },
    { state: "done", outputPath: "/v/talk.edited.mp4", clips, texts, captions: { state: "noTranscript" } },
    { state: "failed", error: "no audio" },
    { state: "cancelled" },
    { state: "unavailable", missing: ["ffmpeg"] },
  ])("takes %o", (status) => {
    expect(isRenderStatus(status)).toBe(true);
  });

  it.each([
    null,
    { state: "done", clips, texts, captions },
    { state: "done", outputPath: "/v/a.mp4", clips: [{ start: "0", end: 1, speed: 1 }], texts, captions },
    { state: "done", outputPath: "/v/a.mp4", clips },
    { state: "done", outputPath: "/v/a.mp4", clips, texts, captions: { state: "done", videoPath: "/v/a.captioned.mp4" } },
    { state: "rendering", clips },
    { state: "rendering", clips, step: "video" },
    { state: "done", outputPath: "/v/a.mp4", clips, captions },
    { state: "rendering", clips, texts: [{ ...text, position: "left" }], step: "video" },
    { state: "rendering", clips, texts: [{ ...text, start: -1 }], step: "video" },
    { state: "rendering", clips, texts: [{ ...text, text: 1 }], step: "video" },
    { state: "rendering", clips, texts: [{ ...text, text: "x".repeat(MAX_TEXT_LENGTH + 1) }], step: "video" },
    { state: "rendering", clips, texts: "Hello", step: "video" },
    { state: "rendering", clips, texts, step: "thumbnail" },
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

  it.each([
    null,
    "done",
    { state: "done", srtPath: "/v/a.srt" },
    { state: "unavailable" },
    { state: "failed", error: 1 },
    { state: "skipped" },
    { state: "retimed" },
  ])("refuses %o", (outcome) => {
    expect(isCaptionsOutcome(outcome)).toBe(false);
  });
});
