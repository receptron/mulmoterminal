import path from "node:path";
import { buildOutputPaths, type TextFixTarget } from "mulmorecast";

/** Where mulmorecast's text fixes for a source video live: beside it, about its edited copy. */
export const textFixTargetOf = (videoPath: string): TextFixTarget => {
  const outputDir = path.dirname(videoPath);
  return { editedVideoPath: buildOutputPaths(videoPath, outputDir).video, outputDir };
};
