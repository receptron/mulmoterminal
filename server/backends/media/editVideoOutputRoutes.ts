import type { Express, Request, Response } from "express";
import { isRecord } from "../../../common/isRecord.js";
import type { OutputJobs } from "./editVideoOutputJob.js";
import { badVideoPath, existingVideo } from "./videoFile.js";

// The routes of one of the card's output jobs, keyed by the source video, whose render the card knows: POST starts it,
// GET reads it, POST on the cancel route stops it. A job that takes more than the video reads it from the start's body;
// a body it cannot read is refused rather than started as a plain run.

const bodyPath = (req: Request): unknown => (isRecord(req.body) ? req.body.videoPath : undefined);

export interface AskedReader<Asked> {
  /** What the start's body asks of the run, or null when it is not something this job takes. */
  read: (body: Record<string, unknown>) => Asked | null;
  /** Said with the 400 when the body cannot be read. */
  expected: string;
}

export function mountOutputJobRoutes<Done extends object, Asked = never>(
  app: Express,
  routes: { route: string; cancelRoute: string },
  jobs: OutputJobs<Done, Asked>,
  asked?: AskedReader<Asked>,
): void {
  app.post(routes.route, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(bodyPath(req));
    if (videoPath === null) {
      badVideoPath(res);
      return;
    }
    const wanted = asked && isRecord(req.body) ? asked.read(req.body) : undefined;
    if (wanted === null) res.status(400).json({ error: asked?.expected });
    else res.json(jobs.start(videoPath, wanted));
  });

  app.get(routes.route, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(req.query.videoPath);
    if (videoPath === null) badVideoPath(res);
    else res.json(jobs.status(videoPath));
  });

  app.post(routes.cancelRoute, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(bodyPath(req));
    if (videoPath === null) badVideoPath(res);
    else res.json(jobs.cancel(videoPath));
  });
}
