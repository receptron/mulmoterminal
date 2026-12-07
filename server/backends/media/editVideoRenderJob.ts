import type { Clip, TimedText } from "../../../plugins/editVideo/edit.js";
import type { CaptionsOutcome, RenderStatus, RenderStep } from "../../../plugins/editVideo/renderStatus.js";
import type { Segment } from "../../../plugins/editVideo/renderable.js";
import { briefError } from "./editVideoAutoEditJob.js";

// The renders the editVideo card starts, one per video at a time. What touches the disk or runs ffmpeg is a tool, so
// the states and what a cancel leaves are decided here and tested without ffmpeg.

export interface RenderTools {
  /** Commands the render needs that this machine does not have. */
  missingCommands: () => string[];
  /**
   * Renders the segments of the video in play order with the texts over it, then its captions, saying which step runs. Rejects
   * only when the video was not written (stopped by `signal` or failed); what became of the captions is in the result.
   */
  render: (
    videoPath: string,
    segments: readonly Segment[],
    texts: readonly TimedText[],
    signal: AbortSignal,
    onStep: (step: RenderStep) => void,
  ) => Promise<RenderResult>;
}

export interface RenderResult {
  outputPath: string;
  captions: CaptionsOutcome;
}

export interface RenderRequest {
  videoPath: string;
  clips: Clip[];
  texts: TimedText[];
  segments: Segment[];
}

export interface RenderJobs {
  start: (request: RenderRequest) => RenderStatus;
  status: (videoPath: string) => RenderStatus;
  cancel: (videoPath: string) => RenderStatus;
  /** Resolves once every render started so far has finished; for tests and shutdown. */
  idle: () => Promise<void>;
}

interface Job {
  status: RenderStatus;
  abort: AbortController | null;
}

export function createRenderJobs(tools: RenderTools): RenderJobs {
  const jobs = new Map<string, Job>();
  const running = new Set<Promise<void>>();

  async function run(request: RenderRequest, job: Job, abort: AbortController): Promise<void> {
    try {
      const onStep = (step: RenderStep) => {
        if (job.status.state === "rendering") job.status = { ...job.status, step };
      };
      const { outputPath, captions } = await tools.render(request.videoPath, request.segments, request.texts, abort.signal, onStep);
      // A render that wrote its file is done, even when a cancel arrived too late to stop it: the file is there.
      job.status = { state: "done", outputPath, clips: request.clips, texts: request.texts, captions };
    } catch (error) {
      job.status = abort.signal.aborted ? { state: "cancelled" } : { state: "failed", error: briefError(error) };
    } finally {
      job.abort = null;
    }
  }

  return {
    start(request) {
      const current = jobs.get(request.videoPath);
      if (current?.status.state === "rendering") return current.status;
      const missing = tools.missingCommands();
      if (missing.length > 0) return { state: "unavailable", missing };
      const abort = new AbortController();
      const job: Job = { status: { state: "rendering", clips: request.clips, texts: request.texts, step: "video" }, abort };
      jobs.set(request.videoPath, job);
      const done = run(request, job, abort);
      running.add(done);
      void done.then(() => running.delete(done));
      return job.status;
    },
    status: (videoPath) => jobs.get(videoPath)?.status ?? { state: "idle" },
    cancel(videoPath) {
      const job = jobs.get(videoPath);
      job?.abort?.abort();
      return job?.status ?? { state: "idle" };
    },
    idle: async () => {
      await Promise.all([...running]);
    },
  };
}
