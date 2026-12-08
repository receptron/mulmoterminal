import type { Express, Request, Response } from "express";
import { isRecord } from "../../../common/isRecord.js";
import type { OutputJobs } from "./editVideoOutputJob.js";
import { badVideoPath, existingVideo } from "./videoFile.js";

// The routes of one of the card's output jobs, keyed by the source video, whose render the card knows: POST starts it,
// GET reads it, POST on the cancel route stops it.

const bodyPath = (req: Request): unknown => (isRecord(req.body) ? req.body.videoPath : undefined);

export function mountOutputJobRoutes<Done extends object>(app: Express, routes: { route: string; cancelRoute: string }, jobs: OutputJobs<Done>): void {
  app.post(routes.route, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(bodyPath(req));
    if (videoPath === null) badVideoPath(res);
    else res.json(jobs.start(videoPath));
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
