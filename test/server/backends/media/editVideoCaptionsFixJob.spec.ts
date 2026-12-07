// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createRenderJobs, type RefusalOf, type RenderRequest, type RenderTools } from "../../../../server/backends/media/editVideoRenderJob";
import type { CaptionsOutcome } from "../../../../plugins/editVideo/renderStatus";

const VIDEO = "/v/talk.mp4";
const CAPTIONED: CaptionsOutcome = { state: "done", videoPath: "/v/talk.edited.captioned.mp4", srtPath: "/v/talk.edited.srt" };
const request: RenderRequest = { videoPath: VIDEO, clips: [{ start: 0, end: 2, speed: 1 }], segments: [{ start_s: 0, end_s: 2, speed: 1 }], texts: [] };
const rendered = { state: "done", outputPath: "/v/talk.edited.mp4", clips: request.clips, texts: [] };

interface Burns {
  signals: AbortSignal[];
  finish: (outcome: CaptionsOutcome | Error) => void;
}

function tools(captions: CaptionsOutcome = CAPTIONED): RenderTools & Burns {
  const waiting: { resolve: (outcome: CaptionsOutcome) => void; reject: (error: Error) => void }[] = [];
  const signals: AbortSignal[] = [];
  return {
    signals,
    missingCommands: () => [],
    render: () => Promise.resolve({ outputPath: rendered.outputPath, captions }),
    burnAgain: (_videoPath, signal) => {
      signals.push(signal);
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }));
    },
    finish: (outcome) => {
      const next = waiting.shift();
      if (outcome instanceof Error) next?.reject(outcome);
      else next?.resolve(outcome);
    },
  };
}

const failedOnly: RefusalOf = () => "failed";
const staleOnly: RefusalOf = () => "stale";

async function renderedJobs(captions: CaptionsOutcome = CAPTIONED) {
  const fake = tools(captions);
  const jobs = createRenderJobs(fake);
  jobs.start(request);
  await jobs.idle();
  return { fake, jobs };
}

describe("fixCaptions", () => {
  it("saves, then burns again as the render's captions step, and ends done with the new captions", async () => {
    const { fake, jobs } = await renderedJobs();
    const saved: string[] = [];
    const answer = await jobs.fixCaptions(
      VIDEO,
      () => {
        saved.push("saved");
        return Promise.resolve();
      },
      failedOnly,
    );
    expect(saved).toEqual(["saved"]);
    expect(answer).toEqual({ state: "saved", status: { state: "rendering", clips: request.clips, texts: [], step: "captions" } });
    expect(jobs.status(VIDEO)).toEqual({ state: "rendering", clips: request.clips, texts: [], step: "captions" });
    const burned: CaptionsOutcome = { ...CAPTIONED, videoPath: "/v/talk.edited.captioned.mp4" };
    fake.finish(burned);
    await jobs.idle();
    expect(jobs.status(VIDEO)).toEqual({ ...rendered, captions: burned });
  });

  it("is taken before the save, so a second fix or a render while saving is refused or told the first", async () => {
    const { jobs } = await renderedJobs();
    const release: (() => void)[] = [];
    const first = jobs.fixCaptions(VIDEO, () => new Promise<void>((resolve) => release.push(resolve)), failedOnly);
    expect(await jobs.fixCaptions(VIDEO, () => Promise.resolve(), failedOnly)).toEqual({
      state: "refused",
      reason: "rendering",
      error: "a render of this video is running",
    });
    expect(jobs.start(request)).toEqual({ state: "rendering", clips: request.clips, texts: [], step: "captions" });
    release[0]?.();
    expect((await first).state).toBe("saved");
  });

  it("puts the render back as it was when the save is refused, saying why", async () => {
    const { fake, jobs } = await renderedJobs();
    const answer = await jobs.fixCaptions(VIDEO, () => Promise.reject(new Error("captions were made again")), staleOnly);
    expect(answer).toEqual({ state: "refused", reason: "stale", error: "captions were made again" });
    expect(jobs.status(VIDEO)).toEqual({ ...rendered, captions: CAPTIONED });
    expect(fake.signals).toEqual([]);
    expect((await jobs.fixCaptions(VIDEO, () => Promise.resolve(), failedOnly)).state).toBe("saved");
  });

  it.each<[string, CaptionsOutcome | null]>([
    ["no render", null],
    ["a render without captions", { state: "noTranscript" }],
    ["a render whose captions failed", { state: "failed", error: "claude failed" }],
  ])("refuses a fix after %s, without saving", async (_name, captions) => {
    const jobs = captions === null ? createRenderJobs(tools()) : (await renderedJobs(captions)).jobs;
    const saved: string[] = [];
    const answer = await jobs.fixCaptions(
      VIDEO,
      () => {
        saved.push("saved");
        return Promise.resolve();
      },
      failedOnly,
    );
    expect(answer.state === "refused" && answer.reason).toBe("notCaptioned");
    expect(saved).toEqual([]);
  });

  it("cancels the burn, keeping the video and saying the captions were stopped", async () => {
    const { fake, jobs } = await renderedJobs();
    await jobs.fixCaptions(VIDEO, () => Promise.resolve(), failedOnly);
    jobs.cancel(VIDEO);
    expect(fake.signals[0]?.aborted).toBe(true);
    fake.finish({ state: "cancelled" });
    await jobs.idle();
    expect(jobs.status(VIDEO)).toEqual({ ...rendered, captions: { state: "cancelled" } });
  });

  it("ends done with a failed captions outcome when the burn throws anyway, never rendering forever", async () => {
    const { fake, jobs } = await renderedJobs();
    await jobs.fixCaptions(VIDEO, () => Promise.resolve(), failedOnly);
    fake.finish(new Error("ffmpeg failed: no font"));
    await jobs.idle();
    expect(jobs.status(VIDEO)).toEqual({ ...rendered, captions: { state: "failed", error: "ffmpeg failed: no font" } });
  });
});
