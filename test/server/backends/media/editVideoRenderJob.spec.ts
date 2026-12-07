// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createRenderJobs, type RenderRequest, type RenderResult, type RenderTools } from "../../../../server/backends/media/editVideoRenderJob";
import type { TimedText } from "../../../../plugins/editVideo/edit";
import type { CaptionsOutcome, RenderStep } from "../../../../plugins/editVideo/renderStatus";

const NO_TRANSCRIPT: CaptionsOutcome = { state: "noTranscript" };

interface FakeRender extends RenderTools {
  calls: { videoPath: string; texts: readonly TimedText[]; signal: AbortSignal; onStep: (step: RenderStep) => void }[];
  finish: (outcome: string | Error) => void;
}

function fakeTools(missing: string[] = [], heedsCancel = true): FakeRender {
  const waiting: { resolve: (result: RenderResult) => void; reject: (error: Error) => void }[] = [];
  const calls: FakeRender["calls"] = [];
  return {
    calls,
    missingCommands: () => missing,
    render: (videoPath, _segments, texts, signal, onStep) => {
      calls.push({ videoPath, texts, signal, onStep });
      return new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
        if (heedsCancel) signal.addEventListener("abort", () => reject(new Error("The operation was aborted")));
      });
    },
    burnAgain: () => Promise.resolve(NO_TRANSCRIPT),
    finish: (outcome) => {
      const next = waiting.shift();
      if (outcome instanceof Error) next?.reject(outcome);
      else next?.resolve({ outputPath: outcome, captions: NO_TRANSCRIPT });
    },
  };
}

const request: RenderRequest = {
  videoPath: "/v/talk.mp4",
  clips: [{ start: 0, end: 2, speed: 1 }],
  texts: [{ text: "Hello", start: 0, end: 1, position: "bottom" }],
  segments: [{ start_s: 0, end_s: 2, speed: 1 }],
};

describe("createRenderJobs", () => {
  it("is idle before any render", () => {
    expect(createRenderJobs(fakeTools()).status("/v/talk.mp4")).toEqual({ state: "idle" });
  });

  it("renders, then says where the file is and which clips it holds", async () => {
    const tools = fakeTools();
    const jobs = createRenderJobs(tools);
    expect(jobs.start(request)).toEqual({ state: "rendering", clips: request.clips, texts: request.texts, step: "video" });
    tools.finish("/v/talk.edited.mp4");
    await jobs.idle();
    expect(jobs.status("/v/talk.mp4")).toEqual({
      state: "done",
      outputPath: "/v/talk.edited.mp4",
      clips: request.clips,
      texts: request.texts,
      captions: NO_TRANSCRIPT,
    });
    expect(tools.calls[0]?.texts).toEqual(request.texts);
  });

  it("says which step runs, and keeps what became of the captions with the result", async () => {
    const tools = fakeTools();
    const jobs = createRenderJobs(tools);
    jobs.start(request);
    tools.calls[0]?.onStep("captions");
    expect(jobs.status("/v/talk.mp4")).toEqual({ state: "rendering", clips: request.clips, texts: request.texts, step: "captions" });
    tools.finish("/v/talk.edited.mp4");
    await jobs.idle();
    tools.calls[0]?.onStep("captions");
    expect(jobs.status("/v/talk.mp4")).toEqual({
      state: "done",
      outputPath: "/v/talk.edited.mp4",
      clips: request.clips,
      texts: request.texts,
      captions: NO_TRANSCRIPT,
    });
  });

  it("renders a video once at a time: a second start while rendering is told the first", async () => {
    const tools = fakeTools();
    const jobs = createRenderJobs(tools);
    jobs.start(request);
    expect(jobs.start({ ...request, clips: [] })).toEqual({ state: "rendering", clips: request.clips, texts: request.texts, step: "video" });
    expect(tools.calls).toHaveLength(1);
    tools.finish("/v/talk.edited.mp4");
    await jobs.idle();
    jobs.start(request);
    expect(tools.calls).toHaveLength(2);
  });

  it("says a failure briefly", async () => {
    const tools = fakeTools();
    const jobs = createRenderJobs(tools);
    jobs.start(request);
    tools.finish(new Error(`ffmpeg failed: ${"x".repeat(5000)}`));
    await jobs.idle();
    const status = jobs.status("/v/talk.mp4");
    expect(status.state).toBe("failed");
    expect(status.state === "failed" && status.error.length).toBeLessThan(1100);
  });

  it("stops a render on cancel, and says it was stopped rather than failed", async () => {
    const tools = fakeTools();
    const jobs = createRenderJobs(tools);
    jobs.start(request);
    expect(jobs.cancel("/v/talk.mp4").state).toBe("rendering");
    expect(tools.calls[0]?.signal.aborted).toBe(true);
    await jobs.idle();
    expect(jobs.status("/v/talk.mp4")).toEqual({ state: "cancelled" });
  });

  it("does not take a cancel that arrives after the render for the render's result", async () => {
    const tools = fakeTools();
    const jobs = createRenderJobs(tools);
    jobs.start(request);
    tools.finish("/v/talk.edited.mp4");
    await jobs.idle();
    expect(jobs.cancel("/v/talk.mp4").state).toBe("done");
  });

  it("says a render that wrote its file is done, even when a cancel came too late to stop it", async () => {
    const tools = fakeTools([], false);
    const jobs = createRenderJobs(tools);
    jobs.start(request);
    jobs.cancel("/v/talk.mp4");
    tools.finish("/v/talk.edited.mp4");
    await jobs.idle();
    expect(jobs.status("/v/talk.mp4")).toEqual({
      state: "done",
      outputPath: "/v/talk.edited.mp4",
      clips: request.clips,
      texts: request.texts,
      captions: NO_TRANSCRIPT,
    });
  });

  it("refuses to start without the commands it needs", () => {
    const tools = fakeTools(["ffprobe"]);
    expect(createRenderJobs(tools).start(request)).toEqual({ state: "unavailable", missing: ["ffprobe"] });
    expect(tools.calls).toEqual([]);
  });
});
