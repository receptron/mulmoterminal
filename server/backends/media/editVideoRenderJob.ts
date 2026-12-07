import type { CaptionsFixAnswer, FixRefusal } from "../../../plugins/editVideo/captionsFix.js";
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
  /** Burns the video's saved caption words into its captioned copy again; never rejects. */
  burnAgain: (videoPath: string, signal: AbortSignal) => Promise<CaptionsOutcome>;
}

/** Why `save` would not take a fix; anything else it throws is `failed`. */
export type RefusalOf = (error: unknown) => FixRefusal;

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
  /**
   * Saves a fix to the captions of the video's last render and burns them again, as that render's captions step. Only
   * a render whose captions are done takes one, and never while anything runs for the video.
   */
  fixCaptions: (videoPath: string, save: () => Promise<void>, refusalOf: RefusalOf) => Promise<CaptionsFixAnswer>;
  /** Resolves once every render started so far has finished; for tests and shutdown. */
  idle: () => Promise<void>;
}

interface Job {
  status: RenderStatus;
  abort: AbortController | null;
}

const refused = (reason: FixRefusal, error: string): CaptionsFixAnswer => ({ state: "refused", reason, error });

/** What fixing a render's captions needs of the jobs: the jobs themselves, the tools, and a way to track the burn. */
interface JobBook {
  jobs: Map<string, Job>;
  tools: RenderTools;
  track: (work: Promise<void>) => void;
}

async function burn(tools: RenderTools, videoPath: string, job: Job, done: Extract<RenderStatus, { state: "done" }>, abort: AbortController): Promise<void> {
  try {
    job.status = { ...done, captions: await tools.burnAgain(videoPath, abort.signal) };
  } catch (error) {
    // burnAgain says what became of the captions itself; a throw anyway must not leave the video rendering forever.
    job.status = { ...done, captions: abort.signal.aborted ? { state: "cancelled" } : { state: "failed", error: briefError(error) } };
  } finally {
    job.abort = null;
  }
}

async function fixCaptionsOf(book: JobBook, videoPath: string, save: () => Promise<void>, refusalOf: RefusalOf): Promise<CaptionsFixAnswer> {
  const job = book.jobs.get(videoPath);
  const done = job?.status;
  if (done?.state === "rendering") return refused("rendering", "a render of this video is running");
  if (job === undefined || done?.state !== "done" || done.captions.state !== "done") {
    return refused("notCaptioned", "the last render of this video here has no captions to fix");
  }
  // Taken before the save, so a second fix or a render waits for this one rather than writing the file beside it.
  const abort = new AbortController();
  job.status = { state: "rendering", clips: done.clips, texts: done.texts, step: "captions" };
  job.abort = abort;
  try {
    await save();
  } catch (error) {
    job.status = done;
    job.abort = null;
    return refused(refusalOf(error), briefError(error));
  }
  book.track(burn(book.tools, videoPath, job, done, abort));
  return { state: "saved", status: job.status };
}

export function createRenderJobs(tools: RenderTools): RenderJobs {
  const jobs = new Map<string, Job>();
  const running = new Set<Promise<void>>();

  function track(work: Promise<void>): void {
    running.add(work);
    void work.then(() => running.delete(work));
  }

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
      track(run(request, job, abort));
      return job.status;
    },
    status: (videoPath) => jobs.get(videoPath)?.status ?? { state: "idle" },
    cancel(videoPath) {
      const job = jobs.get(videoPath);
      job?.abort?.abort();
      return job?.status ?? { state: "idle" };
    },
    fixCaptions: (videoPath, save, refusalOf) => fixCaptionsOf({ jobs, tools, track }, videoPath, save, refusalOf),
    idle: async () => {
      await Promise.all([...running]);
    },
  };
}
