import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildOutputPaths, builtinToolkit, makeCaptionsFor, parseTranscriptJson, type FrameRange, type FrameRate, type Transcript } from "mulmorecast";
import type { CaptionsOutcome } from "../../../plugins/editVideo/renderStatus.js";
import { hasBinary } from "../../infra/process/has-binary.js";
import { runUntil } from "./abortableRunner.js";
import { briefError } from "./editVideoAutoEditJob.js";
import { remapTranscript } from "./editedTranscript.js";

// Captions and topic labels for a video the card rendered, by mulmorecast: the source transcript moved onto the
// edited video's clock, then makeCaptionsFor on the edited video. What touches the disk or runs a command is a tool.

export interface CaptionTools {
  /** Commands captions need that this machine does not have. */
  missingCommands: () => string[];
  /** The transcript at this path, or null when there is none. */
  readTranscript: (transcriptPath: string) => Promise<Transcript | null>;
  writeTranscript: (transcriptPath: string, transcript: Transcript) => Promise<void>;
  /** Words the captions and burns them into a copy of the video; stops once `signal` aborts. */
  makeCaptions: (videoPath: string, signal: AbortSignal) => Promise<{ videoPath: string; srtPath: string }>;
}

/** The render the captions are for: the source, the edited video, and which source frames it kept. */
export interface RenderedEdit {
  sourcePath: string;
  editedPath: string;
  frameRanges: readonly FrameRange[];
  frameRate: FrameRate;
}

const transcriptOf = (videoPath: string): string => buildOutputPaths(videoPath, path.dirname(videoPath)).transcript;

export async function captionsFor(edit: RenderedEdit, signal: AbortSignal, tools: CaptionTools): Promise<CaptionsOutcome> {
  const missing = tools.missingCommands();
  if (missing.length > 0) return { state: "unavailable", missing };
  try {
    const transcript = await tools.readTranscript(transcriptOf(edit.sourcePath));
    if (transcript === null) return { state: "noTranscript" };
    await tools.writeTranscript(transcriptOf(edit.editedPath), remapTranscript(transcript, edit.frameRanges, edit.frameRate));
    signal.throwIfAborted();
    const made = await tools.makeCaptions(edit.editedPath, signal);
    return { state: "done", ...made };
  } catch (error) {
    return signal.aborted ? { state: "cancelled" } : { state: "failed", error: briefError(error) };
  }
}

const isMissing = (error: unknown): boolean => error instanceof Error && "code" in error && error.code === "ENOENT";

async function readTranscript(transcriptPath: string): Promise<Transcript | null> {
  try {
    return parseTranscriptJson(await readFile(transcriptPath, "utf8"));
  } catch (error) {
    if (isMissing(error)) return null;
    throw new Error(`could not read ${transcriptPath}`, { cause: error });
  }
}

export const CAPTION_TOOLS: CaptionTools = {
  missingCommands: () => ["claude"].filter((command) => !hasBinary(command)),
  readTranscript,
  writeTranscript: (transcriptPath, transcript) => writeFile(transcriptPath, `${JSON.stringify(transcript, null, 2)}\n`),
  makeCaptions: async (videoPath, signal) => {
    const { paths } = await makeCaptionsFor({ inputPath: videoPath, outputDir: path.dirname(videoPath) }, builtinToolkit(runUntil(signal)));
    return { videoPath: paths.videoPath, srtPath: paths.srtPath };
  },
};
