import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rename, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Express, Request, Response } from "express";
import { DEFAULT_CUT_OPTIONS, buildOutputPaths, planEdit, renderPlan } from "mulmorecast";
import { isRecord } from "../../../common/isRecord.js";
import { hasBinary } from "../../infra/process/has-binary.js";
import { readVideoEdit } from "../../../plugins/editVideo/edit.js";
import { RENDER_CANCEL_ROUTE, RENDER_ROUTE } from "../../../plugins/editVideo/renderStatus.js";
import { cutsOutside, renderableRanges, type NotRenderable, type SourceRange } from "../../../plugins/editVideo/renderable.js";
import { createRenderJobs, type RenderJobs, type RenderRequest, type RenderTools } from "./editVideoRenderJob.js";
import { existingVideo } from "./videoFile.js";

// The editVideo card's own render: the clips it holds, rendered by mulmorecast beside the source as `<name>.edited.mp4`.
// mulmorecast renders kept ranges of the source, so only an edit in source order at normal speed comes here; the card
// sends any other edit to the agent.

const execFileAsync = promisify(execFile);
/** ffmpeg's messages for a long render; more is a runaway log, not a diagnosis. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const RENDERED_SUFFIX = ".mp4";

/** mulmorecast's command runner, stopped by `signal`: what makes a render cancellable. */
const runUntil =
  (signal: AbortSignal) =>
  async (command: string, args: readonly string[]): Promise<string> => {
    try {
      const { stdout } = await execFileAsync(command, [...args], { signal, maxBuffer: MAX_OUTPUT_BYTES, encoding: "utf8" });
      return stdout;
    } catch (error) {
      const stderr = isRecord(error) && typeof error.stderr === "string" ? error.stderr.trim() : "";
      throw new Error(`${command} failed: ${stderr || (error instanceof Error ? error.message : String(error))}`, { cause: error });
    }
  };

/** Every frame outside the clips is a hand cut, and nothing is cut for being quiet: what is left is exactly the clips. */
const KEEP_ALL_SOUND = { ...DEFAULT_CUT_OPTIONS, minCut_s: Number.POSITIVE_INFINITY };

/** Rendered beside the result first and moved over it only once whole, so a failed render never leaves half a video. */
async function renderWithRecast(videoPath: string, ranges: readonly SourceRange[], signal: AbortSignal): Promise<string> {
  const outputPath = buildOutputPaths(videoPath, path.dirname(videoPath)).video;
  const partialPath = `${outputPath.slice(0, -RENDERED_SUFFIX.length)}.${randomUUID()}.partial${RENDERED_SUFFIX}`;
  const plan = await planEdit(videoPath, KEEP_ALL_SOUND, undefined, cutsOutside(ranges));
  signal.throwIfAborted();
  try {
    await renderPlan(videoPath, partialPath, plan, runUntil(signal));
    await rename(partialPath, outputPath);
    return outputPath;
  } catch (error) {
    await rm(partialPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

const TOOLS: RenderTools = {
  missingCommands: () => ["ffmpeg", "ffprobe"].filter((command) => !hasBinary(command)),
  render: renderWithRecast,
};

const REASONS: Record<NotRenderable, string> = {
  speed: "a clip plays at another speed; only normal speed can be rendered here",
  order: "the clips are out of source order or overlap; only clips in source order can be rendered here",
  empty: "there are no clips to render",
};

async function readRequest(body: unknown): Promise<RenderRequest | { status: number; error: string }> {
  if (!isRecord(body)) return { status: 400, error: "the body must be an object" };
  const videoPath = await existingVideo(body.videoPath);
  if (videoPath === null) return { status: 400, error: "`videoPath` must be an absolute path to a video that exists" };
  if (!Array.isArray(body.clips)) return { status: 400, error: "`clips` must be a list" };
  const read = readVideoEdit({ videoPath, clips: body.clips, texts: [] });
  if (!read.ok) return { status: 400, error: read.message };
  if (read.problems.length > 0) return { status: 400, error: read.problems.join("; ") };
  const renderable = renderableRanges(read.edit.clips);
  if (!renderable.ok) return { status: 422, error: REASONS[renderable.reason] };
  return { videoPath, clips: read.edit.clips, ranges: renderable.ranges };
}

const badPath = (res: Response) => res.status(400).json({ error: "`videoPath` must be an absolute path to a video that exists" });

export function mountEditVideoRenderRoutes(app: Express, jobs: RenderJobs = createRenderJobs(TOOLS)): void {
  app.post(RENDER_ROUTE, async (req: Request, res: Response) => {
    const request = await readRequest(req.body);
    if ("error" in request) {
      res.status(request.status).json({ error: request.error });
      return;
    }
    res.json(jobs.start(request));
  });

  app.get(RENDER_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(req.query.videoPath);
    if (videoPath === null) badPath(res);
    else res.json(jobs.status(videoPath));
  });

  app.post(RENDER_CANCEL_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(isRecord(req.body) ? req.body.videoPath : undefined);
    if (videoPath === null) badPath(res);
    else res.json(jobs.cancel(videoPath));
  });
}
