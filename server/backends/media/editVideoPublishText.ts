import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { buildOutputPaths, builtinToolkit, writePublishTextFor } from "mulmorecast";
import { isRecord } from "../../../common/isRecord.js";
import { PUBLISH_TEXT_CANCEL_ROUTE, PUBLISH_TEXT_ROUTE } from "../../../plugins/editVideo/publishTextStatus.js";
import { hasBinary } from "../../infra/process/has-binary.js";
import { runUntil } from "./abortableRunner.js";
import type { PublishTextJobs, PublishTextTools } from "./editVideoPublishTextJob.js";
import { badVideoPath, existingVideo } from "./videoFile.js";

// The editVideo card's publish text: mulmorecast writes it from the edited video's transcript with Claude Code, and
// the card shows the file it wrote. Keyed by the source video, whose render the card knows.

async function write(videoPath: string, signal: AbortSignal): Promise<{ textPath: string; text: string }> {
  const outputDir = path.dirname(videoPath);
  const editedPath = buildOutputPaths(videoPath, outputDir).video;
  const { youtubePath } = await writePublishTextFor({ inputPath: editedPath, outputDir }, builtinToolkit(runUntil(signal)));
  return { textPath: youtubePath, text: await readFile(youtubePath, "utf8") };
}

export const PUBLISH_TEXT_TOOLS: PublishTextTools = {
  missingCommands: () => ["claude"].filter((command) => !hasBinary(command)),
  write,
};

const bodyPath = (req: Request): unknown => (isRecord(req.body) ? req.body.videoPath : undefined);

export function mountPublishTextRoutes(app: Express, jobs: PublishTextJobs): void {
  app.post(PUBLISH_TEXT_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(bodyPath(req));
    if (videoPath === null) badVideoPath(res);
    else res.json(jobs.start(videoPath));
  });

  app.get(PUBLISH_TEXT_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(req.query.videoPath);
    if (videoPath === null) badVideoPath(res);
    else res.json(jobs.status(videoPath));
  });

  app.post(PUBLISH_TEXT_CANCEL_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(bodyPath(req));
    if (videoPath === null) badVideoPath(res);
    else res.json(jobs.cancel(videoPath));
  });
}
