import path from "node:path";
import { buildOutputPaths, builtinToolkit, makeThumbnailFor, type ThumbnailStepRequest } from "mulmorecast";
import type { ThumbnailMade } from "../../../plugins/editVideo/thumbnailStatus.js";
import { hasBinary } from "../../infra/process/has-binary.js";
import { runUntil } from "./abortableRunner.js";
import type { OutputJobTools } from "./editVideoOutputJob.js";

// The editVideo card's thumbnail: mulmorecast picks a frame of the edited video and burns in a catch line Claude Code
// wrote from its transcript. Faces are not looked for: that needs packages this app does not install.

async function make(videoPath: string, signal: AbortSignal): Promise<ThumbnailMade> {
  const outputDir = path.dirname(videoPath);
  const editedPath = buildOutputPaths(videoPath, outputDir).video;
  const request: ThumbnailStepRequest = { inputPath: editedPath, outputDir, faces: "none" };
  const { thumbnail, thumbnailPath } = await makeThumbnailFor(request, builtinToolkit(runUntil(signal)));
  return { thumbnailPath, catchLine: thumbnail.catchLine };
}

export const THUMBNAIL_TOOLS: OutputJobTools<ThumbnailMade> = {
  missingCommands: () => ["claude", "ffmpeg", "ffprobe"].filter((command) => !hasBinary(command)),
  make,
};
