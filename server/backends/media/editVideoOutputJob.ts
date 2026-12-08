import type { Clip } from "../../../plugins/editVideo/edit.js";
import type { OutputJobBlock, OutputJobStatus } from "../../../plugins/editVideo/outputJobStatus.js";
import type { RenderStatus } from "../../../plugins/editVideo/renderStatus.js";
import { briefError } from "./editVideoAutoEditJob.js";

// A file the editVideo card has mulmorecast make from its last render (the publish text, the thumbnail), one per video
// at a time. What runs claude or touches the disk is a tool, so the states, what may start, and what a cancel leaves
// are decided here and tested without either.

/** `Asked` is what a start may ask of the run beyond making it again as before, such as the thumbnail's fixed catch line. */
export interface OutputJobTools<Done extends object, Asked = never> {
  /** Commands making it, as asked, needs that this machine does not have. */
  missingCommands: (asked?: Asked) => string[];
  /** Makes it from the source video's edited copy; stops once `signal` aborts. */
  make: (videoPath: string, signal: AbortSignal, asked?: Asked) => Promise<Done>;
}

export interface OutputJobs<Done extends object, Asked = never> {
  start: (videoPath: string, asked?: Asked) => OutputJobStatus<Done>;
  status: (videoPath: string) => OutputJobStatus<Done>;
  cancel: (videoPath: string) => OutputJobStatus<Done>;
  /** Cancels the video's job and resolves once it has finished, so nothing it reads is still being read. */
  stop: (videoPath: string) => Promise<void>;
  /** Resolves once every job started so far has finished; for tests and shutdown. */
  idle: () => Promise<void>;
}

interface Job<Done extends object> {
  status: OutputJobStatus<Done>;
  abort: AbortController | null;
  finished: Promise<void>;
}

export function createOutputJobs<Done extends object, Asked = never>(
  tools: OutputJobTools<Done, Asked>,
  renderStatus: (videoPath: string) => RenderStatus,
): OutputJobs<Done, Asked> {
  const jobs = new Map<string, Job<Done>>();
  const running = new Set<Promise<void>>();
  const blocked = (reason: OutputJobBlock): OutputJobStatus<Done> => ({ state: "blocked", reason });

  // The file is made from the transcript as it starts; a render after that makes it an earlier edit's, which its clips tell.
  async function run(videoPath: string, job: Job<Done>, abort: AbortController, clips: Clip[], asked: Asked | undefined): Promise<void> {
    try {
      const made = await tools.make(videoPath, abort.signal, asked);
      job.status = { ...made, state: "done", clips };
    } catch (error) {
      job.status = abort.signal.aborted ? { state: "cancelled" } : { state: "failed", error: briefError(error) };
    } finally {
      job.abort = null;
    }
  }

  return {
    start(videoPath, asked) {
      const current = jobs.get(videoPath);
      if (current?.status.state === "working") return current.status;
      const render = renderStatus(videoPath);
      if (render.state === "rendering") return blocked("rendering");
      // It reads the edited transcript, which only a render whose captions finished leaves.
      if (render.state !== "done" || render.captions.state !== "done") return blocked("noTranscript");
      const missing = tools.missingCommands(asked);
      if (missing.length > 0) return { state: "unavailable", missing };
      const abort = new AbortController();
      const job: Job<Done> = { status: { state: "working", clips: render.clips }, abort, finished: Promise.resolve() };
      jobs.set(videoPath, job);
      const done = run(videoPath, job, abort, render.clips, asked);
      job.finished = done;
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
    async stop(videoPath) {
      const job = jobs.get(videoPath);
      job?.abort?.abort();
      await job?.finished;
    },
    idle: async () => {
      await Promise.all([...running]);
    },
  };
}
