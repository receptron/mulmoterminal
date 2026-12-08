import type { RenderStatus } from "../../../plugins/editVideo/renderStatus.js";
import type { OutputJobs } from "./editVideoOutputJob.js";
import type { RenderJobs, RenderRequest } from "./editVideoRenderJob.js";

// A render replaces the edited video and its transcript, which the output jobs (publish text, thumbnail) read. So a
// render first stops the video's output jobs and waits for them, and while it waits it already counts as rendering,
// so no output job starts in between.

export interface RenderGate {
  /** The render status the output jobs decide from: a render waiting to start is already rendering. */
  status: (videoPath: string) => RenderStatus;
  start: (request: RenderRequest, outputs: readonly Pick<OutputJobs<object>, "stop">[]) => Promise<RenderStatus>;
}

export function createRenderGate(jobs: RenderJobs): RenderGate {
  const starting = new Map<string, RenderStatus>();
  return {
    status: (videoPath) => starting.get(videoPath) ?? jobs.status(videoPath),
    async start(request, outputs) {
      const waiting = starting.get(request.videoPath);
      if (waiting) return waiting;
      starting.set(request.videoPath, { state: "rendering", clips: request.clips, texts: request.texts, step: "video" });
      try {
        await Promise.all(outputs.map((output) => output.stop(request.videoPath)));
        return jobs.start(request);
      } finally {
        starting.delete(request.videoPath);
      }
    },
  };
}
