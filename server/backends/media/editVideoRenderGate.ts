import type { RenderStatus } from "../../../plugins/editVideo/renderStatus.js";
import type { OutputJobs } from "./editVideoOutputJob.js";
import type { RenderJobs, RenderRequest } from "./editVideoRenderJob.js";

// A render replaces the edited video and its transcript, which the output jobs (publish text, thumbnail) read. So a
// render first stops the video's output jobs and waits for them, and while it waits it already counts as rendering,
// so no output job starts in between. A cancel during the wait means the render never starts, unless another render is
// asked for before the wait ends: that one takes its place, as a render asked for after a cancel would.

export interface RenderGate {
  /** The render status the output jobs and the card read: a render waiting to start is already rendering. */
  status: (videoPath: string) => RenderStatus;
  start: (request: RenderRequest, outputs: readonly Pick<OutputJobs<object>, "stop">[]) => Promise<RenderStatus>;
  cancel: (videoPath: string) => RenderStatus;
}

interface Waiting {
  request: RenderRequest;
  status: RenderStatus;
  cancelled: boolean;
}

const waitingFor = (request: RenderRequest): Waiting => ({
  request,
  status: { state: "rendering", clips: request.clips, texts: request.texts, step: "video" },
  cancelled: false,
});

export function createRenderGate(jobs: RenderJobs): RenderGate {
  const starting = new Map<string, Waiting>();
  return {
    status: (videoPath) => starting.get(videoPath)?.status ?? jobs.status(videoPath),
    async start(request, outputs) {
      const already = starting.get(request.videoPath);
      if (already && !already.cancelled) return already.status;
      if (already) {
        Object.assign(already, waitingFor(request));
        return already.status;
      }
      const waiting = waitingFor(request);
      starting.set(request.videoPath, waiting);
      try {
        await Promise.all(outputs.map((output) => output.stop(request.videoPath)));
      } finally {
        starting.delete(request.videoPath);
      }
      // Cancelled before it began: nothing was replaced, so the video keeps its last render.
      return waiting.cancelled ? jobs.status(request.videoPath) : jobs.start(waiting.request);
    },
    cancel(videoPath) {
      const waiting = starting.get(videoPath);
      if (!waiting) return jobs.cancel(videoPath);
      waiting.cancelled = true;
      return waiting.status;
    },
  };
}
