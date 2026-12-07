import type { Clip } from "../../../plugins/editVideo/edit.js";
import type { PublishTextBlock, PublishTextStatus } from "../../../plugins/editVideo/publishTextStatus.js";
import type { RenderStatus } from "../../../plugins/editVideo/renderStatus.js";
import { briefError } from "./editVideoAutoEditJob.js";

// The publish text the editVideo card asks for, one per video at a time. What runs claude or touches the disk is a
// tool, so the states, what may start, and what a cancel leaves are decided here and tested without either.

export interface PublishTextTools {
  /** Commands writing needs that this machine does not have. */
  missingCommands: () => string[];
  /** Writes the publish text of the source video's edited copy; stops once `signal` aborts. */
  write: (videoPath: string, signal: AbortSignal) => Promise<{ textPath: string; text: string }>;
}

export interface PublishTextJobs {
  start: (videoPath: string) => PublishTextStatus;
  status: (videoPath: string) => PublishTextStatus;
  cancel: (videoPath: string) => PublishTextStatus;
  /** Resolves once every job started so far has finished; for tests and shutdown. */
  idle: () => Promise<void>;
}

interface Job {
  status: PublishTextStatus;
  abort: AbortController | null;
}

const blocked = (reason: PublishTextBlock): PublishTextStatus => ({ state: "blocked", reason });

export function createPublishTextJobs(tools: PublishTextTools, renderStatus: (videoPath: string) => RenderStatus): PublishTextJobs {
  const jobs = new Map<string, Job>();
  const running = new Set<Promise<void>>();

  // The text is read from the transcript as it starts; a render after that makes it an earlier edit's, which its clips tell.
  async function run(videoPath: string, job: Job, abort: AbortController, clips: Clip[]): Promise<void> {
    try {
      const written = await tools.write(videoPath, abort.signal);
      job.status = { state: "done", ...written, clips };
    } catch (error) {
      job.status = abort.signal.aborted ? { state: "cancelled" } : { state: "failed", error: briefError(error) };
    } finally {
      job.abort = null;
    }
  }

  return {
    start(videoPath) {
      const current = jobs.get(videoPath);
      if (current?.status.state === "writing") return current.status;
      const render = renderStatus(videoPath);
      if (render.state === "rendering") return blocked("rendering");
      // It writes from the edited transcript, which only a render whose captions finished leaves.
      if (render.state !== "done" || render.captions.state !== "done") return blocked("noTranscript");
      const missing = tools.missingCommands();
      if (missing.length > 0) return { state: "unavailable", missing };
      const abort = new AbortController();
      const job: Job = { status: { state: "writing", clips: render.clips }, abort };
      jobs.set(videoPath, job);
      const done = run(videoPath, job, abort, render.clips);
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
