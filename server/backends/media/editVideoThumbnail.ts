import path from "node:path";
import { buildOutputPaths, builtinToolkit, makeThumbnailFor, readCatchLineToFix, saveCatchLineFix, type ThumbnailStepRequest } from "mulmorecast";
import type { ThumbnailAsked, ThumbnailMade } from "../../../plugins/editVideo/thumbnailStatus.js";
import { hasBinary } from "../../infra/process/has-binary.js";
import { runUntil } from "./abortableRunner.js";
import type { OutputJobTools } from "./editVideoOutputJob.js";
import { textFixTargetOf } from "./editVideoTextFixTarget.js";

// The editVideo card's thumbnail: mulmorecast picks a frame of the edited video and burns in a catch line Claude Code
// wrote from its transcript. Faces are not looked for: that needs packages this app does not install. A fixed line is
// saved in the same run that draws it, so no other run of this video's thumbnail can come between the two.

async function make(videoPath: string, signal: AbortSignal, asked: ThumbnailAsked = {}): Promise<ThumbnailMade> {
  const outputDir = path.dirname(videoPath);
  const target = textFixTargetOf(videoPath);
  if ("catchLine" in asked) await saveCatchLineFix(target, asked.catchLine);
  signal.throwIfAborted();
  const request: ThumbnailStepRequest = {
    inputPath: buildOutputPaths(videoPath, outputDir).video,
    outputDir,
    faces: "none",
    regenerate: "regenerate" in asked,
  };
  const { thumbnail, thumbnailPath } = await makeThumbnailFor(request, builtinToolkit(runUntil(signal)));
  const toFix = await readCatchLineToFix(target);
  if (toFix === undefined) throw new Error(`mulmorecast made ${thumbnailPath} but kept no catch line beside it to fix`);
  return { thumbnailPath, catchLine: thumbnail.catchLine, madeFrom: toFix.madeFrom, maxChars: toFix.maxChars };
}

export const THUMBNAIL_TOOLS: OutputJobTools<ThumbnailMade, ThumbnailAsked> = {
  // A fixed line is drawn as it is, so only a line Claude Code writes needs `claude`.
  missingCommands: (asked = {}) => [...("catchLine" in asked ? [] : ["claude"]), "ffmpeg", "ffprobe"].filter((command) => !hasBinary(command)),
  make,
};
