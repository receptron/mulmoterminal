import { describe, expect, it } from "vitest";
import { isCaptionedRender } from "../../../plugins/editVideo/captionedRender";
import type { CaptionsOutcome, RenderStatus } from "../../../plugins/editVideo/renderStatus";

const clips = [{ start: 0, end: 1, speed: 1 }];
const captioned: CaptionsOutcome = { state: "done", videoPath: "/v/c.mp4", srtPath: "/v/c.srt" };
const uncaptioned: CaptionsOutcome[] = [
  { state: "noTranscript" },
  { state: "unavailable", missing: ["whisper"] },
  { state: "failed", error: "e" },
  { state: "cancelled" },
];
const doneWith = (captions: CaptionsOutcome): RenderStatus => ({ state: "done", outputPath: "/v/o.mp4", clips, texts: [], captions });
const notDone: (RenderStatus | null)[] = [
  null,
  { state: "idle" },
  { state: "rendering", clips, texts: [], step: "captions" },
  { state: "failed", error: "x" },
  { state: "cancelled" },
  { state: "unavailable", missing: ["ffmpeg"] },
];

describe("isCaptionedRender", () => {
  it("holds for a finished render of the card's edit whose captions are done", () => {
    expect(isCaptionedRender(doneWith(captioned), false)).toBe(true);
  });

  it("does not hold once the card's edit has moved on", () => {
    expect(isCaptionedRender(doneWith(captioned), true)).toBe(false);
  });

  it.each(uncaptioned)("does not hold for a finished render whose captions ended %o", (captions) => {
    expect([isCaptionedRender(doneWith(captions), false), isCaptionedRender(doneWith(captions), true)]).toEqual([false, false]);
  });

  it.each(notDone)("does not hold for a render that is not finished: %o", (render) => {
    expect([isCaptionedRender(render, false), isCaptionedRender(render, true)]).toEqual([false, false]);
  });
});
