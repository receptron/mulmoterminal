import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { buildOutputPaths, renderSegments } from "mulmorecast";
import { isRecord } from "../../../common/isRecord.js";
import { hasBinary } from "../../infra/process/has-binary.js";
import { readVideoEdit, type TimedText } from "../../../plugins/editVideo/edit.js";
import { RENDER_CANCEL_ROUTE, RENDER_ROUTE, type RenderStep } from "../../../plugins/editVideo/renderStatus.js";
import { CAPTIONS_FIX_ROUTE, isCaptionsFix, type CaptionsFixAnswer, type FixRefusal } from "../../../plugins/editVideo/captionsFix.js";
import { CAPTION_TOOLS, burnAgain, captionFilesOf, captionsFor, type RenderedEdit } from "./editVideoCaptions.js";
import { burnCardTexts } from "./editVideoCardText.js";
import { CAPTION_FIX_TOOLS, CaptionFixRefused, type CaptionFixTools } from "./editVideoCaptionsFix.js";
import { PUBLISH_TEXT_CANCEL_ROUTE, PUBLISH_TEXT_ROUTE, type PublishTextWritten } from "../../../plugins/editVideo/publishTextStatus.js";
import {
  THUMBNAIL_CANCEL_ROUTE,
  THUMBNAIL_ROUTE,
  thumbnailAskedOf,
  type ThumbnailAsked,
  type ThumbnailMade,
} from "../../../plugins/editVideo/thumbnailStatus.js";
import { createOutputJobs, type OutputJobTools } from "./editVideoOutputJob.js";
import { mountOutputJobRoutes } from "./editVideoOutputRoutes.js";
import { PUBLISH_TEXT_TOOLS } from "./editVideoPublishText.js";
import { createRenderGate, type RenderGate } from "./editVideoRenderGate.js";
import { THUMBNAIL_TOOLS } from "./editVideoThumbnail.js";
import { renderableSegments, type NotRenderable, type Segment } from "../../../plugins/editVideo/renderable.js";
import { createRenderJobs, type RenderJobs, type RenderRequest, type RenderResult, type RenderTools } from "./editVideoRenderJob.js";
import { badVideoPath, existingVideo } from "./videoFile.js";

// The editVideo card's own render: the clips it holds, in play order at their speeds, rendered by mulmorecast beside the
// source as `<name>.edited.mp4` with the card's text over the video burned in, then its captions.

const RENDERED_SUFFIX = ".mp4";

const partialBeside = (outputPath: string): string => `${outputPath.slice(0, -RENDERED_SUFFIX.length)}.${randomUUID()}.partial${RENDERED_SUFFIX}`;

/** Rendered beside the result first and moved over it only once whole, so a failed render never leaves half a video;
 *  with text, the cut is one partial file and the text pass another. */
async function renderVideo(videoPath: string, segments: readonly Segment[], texts: readonly TimedText[], signal: AbortSignal): Promise<RenderedEdit> {
  const outputPath = editedPathOf(videoPath);
  const [cutPath, textPath] = [partialBeside(outputPath), partialBeside(outputPath)];
  try {
    const cut = await renderSegments({ inputPath: videoPath, outputPath: cutPath, segments, signal });
    if (texts.length > 0) await burnCardTexts(cutPath, textPath, texts, signal);
    // A stop that arrives after the last pass leaves the earlier video and, until its caption files go, its captions.
    signal.throwIfAborted();
    // Caption files of the video being replaced go first: none may be read as the new video's, even for a moment.
    await CAPTION_TOOLS.removeFiles(captionFilesOf(outputPath));
    signal.throwIfAborted();
    await rename(texts.length > 0 ? textPath : cutPath, outputPath);
    return { sourcePath: videoPath, editedPath: outputPath, segments: cut.segments, frameRate: cut.frameRate };
  } finally {
    await Promise.all([cutPath, textPath].map((partial) => rm(partial, { force: true }).catch(() => undefined)));
  }
}

/** The video, then its captions: a captions failure is told with the render, which is done once the video is written. */
async function renderWithCaptions(
  videoPath: string,
  segments: readonly Segment[],
  texts: readonly TimedText[],
  signal: AbortSignal,
  onStep: (step: RenderStep) => void,
): Promise<RenderResult> {
  const edit = await renderVideo(videoPath, segments, texts, signal);
  onStep("captions");
  return { outputPath: edit.editedPath, captions: await captionsFor(edit, signal, CAPTION_TOOLS) };
}

const editedPathOf = (videoPath: string): string => buildOutputPaths(videoPath, path.dirname(videoPath)).video;

const TOOLS: RenderTools = {
  missingCommands: () => ["ffmpeg", "ffprobe"].filter((command) => !hasBinary(command)),
  render: renderWithCaptions,
  burnAgain: (videoPath, signal) => burnAgain(editedPathOf(videoPath), signal, CAPTION_TOOLS),
};

const refusalOf = (error: unknown): FixRefusal => (error instanceof CaptionFixRefused ? error.reason : "failed");

const REASONS: Record<NotRenderable, string> = {
  empty: "there are no clips to render",
};

async function readRequest(body: unknown): Promise<RenderRequest | { status: number; error: string }> {
  if (!isRecord(body)) return { status: 400, error: "the body must be an object" };
  const videoPath = await existingVideo(body.videoPath);
  if (videoPath === null) return { status: 400, error: "`videoPath` must be an absolute path to a video that exists" };
  if (!Array.isArray(body.clips)) return { status: 400, error: "`clips` must be a list" };
  if (body.texts !== undefined && !Array.isArray(body.texts)) return { status: 400, error: "`texts` must be a list" };
  const read = readVideoEdit({ videoPath, clips: body.clips, texts: body.texts ?? [] });
  if (!read.ok) return { status: 400, error: read.message };
  if (read.problems.length > 0) return { status: 400, error: read.problems.join("; ") };
  const renderable = renderableSegments(read.edit.clips);
  if (!renderable.ok) return { status: 422, error: REASONS[renderable.reason] };
  return { videoPath, clips: read.edit.clips, texts: read.edit.texts, segments: renderable.segments };
}

const refusedWhileRendering: CaptionsFixAnswer = { state: "refused", reason: "rendering", error: "a render of this video is running" };

function mountCaptionsFixRoutes(app: Express, jobs: RenderJobs, fixTools: CaptionFixTools, gate: RenderGate): void {
  app.get(CAPTIONS_FIX_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(req.query.videoPath);
    if (videoPath === null) {
      badVideoPath(res);
      return;
    }
    // Only the words of a render here whose captions just finished: captions.json outlives a render of another edit, and
    // a render waiting to start is about to replace them.
    const status = gate.status(videoPath);
    if (status.state !== "done" || status.captions.state !== "done") {
      res.json({ state: "none" });
      return;
    }
    try {
      res.json(await fixTools.read(videoPath));
    } catch (error) {
      res.status(500).json({ error: `could not read the captions of ${videoPath}: ${error instanceof Error ? error.message : String(error)}` });
    }
  });

  app.post(CAPTIONS_FIX_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(isRecord(req.body) ? req.body.videoPath : undefined);
    if (videoPath === null) {
      badVideoPath(res);
      return;
    }
    if (!isCaptionsFix(req.body)) {
      res.status(400).json({ error: "the fix needs `madeFrom` and lists of words for `cues`, `telops` and `topics`" });
      return;
    }
    const { madeFrom, cues, telops, topics } = req.body;
    // A render waiting for the output jobs to stop is not in `jobs` yet, but it will replace these captions.
    if (gate.status(videoPath).state === "rendering") {
      res.json(refusedWhileRendering);
      return;
    }
    res.json(await jobs.fixCaptions(videoPath, () => fixTools.save(videoPath, { madeFrom, cues, telops, topics }), refusalOf));
  });
}

export function mountEditVideoRenderRoutes(
  app: Express,
  jobs: RenderJobs = createRenderJobs(TOOLS),
  fixTools: CaptionFixTools = CAPTION_FIX_TOOLS,
  outputTools: { publish: OutputJobTools<PublishTextWritten>; thumbnail: OutputJobTools<ThumbnailMade, ThumbnailAsked> } = {
    publish: PUBLISH_TEXT_TOOLS,
    thumbnail: THUMBNAIL_TOOLS,
  },
): void {
  const gate = createRenderGate(jobs);
  const publishJobs = createOutputJobs(outputTools.publish, gate.status);
  const thumbnailJobs = createOutputJobs(outputTools.thumbnail, gate.status);
  mountCaptionsFixRoutes(app, jobs, fixTools, gate);
  mountOutputJobRoutes(app, { route: PUBLISH_TEXT_ROUTE, cancelRoute: PUBLISH_TEXT_CANCEL_ROUTE }, publishJobs);
  mountOutputJobRoutes(app, { route: THUMBNAIL_ROUTE, cancelRoute: THUMBNAIL_CANCEL_ROUTE }, thumbnailJobs, {
    read: thumbnailAskedOf,
    expected: "a thumbnail is started with `catchLine: { madeFrom, catchLine }` or `regenerate: true`, not both",
  });
  app.post(RENDER_ROUTE, async (req: Request, res: Response) => {
    const request = await readRequest(req.body);
    if ("error" in request) {
      res.status(request.status).json({ error: request.error });
      return;
    }
    res.json(await gate.start(request, [publishJobs, thumbnailJobs]));
  });

  app.get(RENDER_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(req.query.videoPath);
    if (videoPath === null) badVideoPath(res);
    else res.json(gate.status(videoPath));
  });

  app.post(RENDER_CANCEL_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(isRecord(req.body) ? req.body.videoPath : undefined);
    if (videoPath === null) badVideoPath(res);
    else res.json(gate.cancel(videoPath));
  });
}
