// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createRenderJobs, type RenderRequest, type RenderTools } from "../../../../server/backends/media/editVideoRenderJob";

interface FakeRender extends RenderTools {
  calls: { videoPath: string; signal: AbortSignal }[];
  finish: (outcome: string | Error) => void;
}

function fakeTools(missing: string[] = [], heedsCancel = true): FakeRender {
  const waiting: { resolve: (path: string) => void; reject: (error: Error) => void }[] = [];
  const calls: FakeRender["calls"] = [];
  return {
    calls,
    missingCommands: () => missing,
    render: (videoPath, _ranges, signal) => {
      calls.push({ videoPath, signal });
      return new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
        if (heedsCancel) signal.addEventListener("abort", () => reject(new Error("The operation was aborted")));
      });
    },
    finish: (outcome) => {
      const next = waiting.shift();
      if (outcome instanceof Error) next?.reject(outcome);
      else next?.resolve(outcome);
    },
  };
}

const request: RenderRequest = { videoPath: "/v/talk.mp4", clips: [{ start: 0, end: 2, speed: 1 }], ranges: [{ start_s: 0, end_s: 2 }] };

describe("createRenderJobs", () => {
  it("is idle before any render", () => {
    expect(createRenderJobs(fakeTools()).status("/v/talk.mp4")).toEqual({ state: "idle" });
  });

  it("renders, then says where the file is and which clips it holds", async () => {
    const tools = fakeTools();
    const jobs = createRenderJobs(tools);
    expect(jobs.start(request)).toEqual({ state: "rendering", clips: request.clips });
    tools.finish("/v/talk.edited.mp4");
    await jobs.idle();
    expect(jobs.status("/v/talk.mp4")).toEqual({ state: "done", outputPath: "/v/talk.edited.mp4", clips: request.clips });
  });

  it("renders a video once at a time: a second start while rendering is told the first", async () => {
    const tools = fakeTools();
    const jobs = createRenderJobs(tools);
    jobs.start(request);
    expect(jobs.start({ ...request, clips: [] })).toEqual({ state: "rendering", clips: request.clips });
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
    expect(jobs.status("/v/talk.mp4")).toEqual({ state: "done", outputPath: "/v/talk.edited.mp4", clips: request.clips });
  });

  it("refuses to start without the commands it needs", () => {
    const tools = fakeTools(["ffprobe"]);
    expect(createRenderJobs(tools).start(request)).toEqual({ state: "unavailable", missing: ["ffprobe"] });
    expect(tools.calls).toEqual([]);
  });
});
