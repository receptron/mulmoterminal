import { readFile } from "node:fs/promises";
import path from "node:path";
import { buildOutputPaths, builtinToolkit, writePublishTextFor } from "mulmorecast";
import type { PublishTextWritten } from "../../../plugins/editVideo/publishTextStatus.js";
import { hasBinary } from "../../infra/process/has-binary.js";
import { runUntil } from "./abortableRunner.js";
import type { OutputJobTools } from "./editVideoOutputJob.js";

// The editVideo card's publish text: mulmorecast writes it from the edited video's transcript with Claude Code, and
// the card shows the file it wrote.

async function write(videoPath: string, signal: AbortSignal): Promise<PublishTextWritten> {
  const outputDir = path.dirname(videoPath);
  const editedPath = buildOutputPaths(videoPath, outputDir).video;
  const { youtubePath } = await writePublishTextFor({ inputPath: editedPath, outputDir }, builtinToolkit(runUntil(signal)));
  return { textPath: youtubePath, text: await readFile(youtubePath, "utf8") };
}

export const PUBLISH_TEXT_TOOLS: OutputJobTools<PublishTextWritten> = {
  missingCommands: () => ["claude"].filter((command) => !hasBinary(command)),
  make: write,
};
