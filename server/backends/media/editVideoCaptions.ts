import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  buildOutputPaths,
  builtinToolkit,
  makeCaptionsFor,
  parseTranscriptJson,
  remapTranscriptToSegments,
  type FrameRate,
  type PlannedSegment,
  type Transcript,
} from "mulmorecast";
import type { CaptionsOutcome } from "../../../plugins/editVideo/renderStatus.js";
import { hasBinary } from "../../infra/process/has-binary.js";
import { runUntil } from "./abortableRunner.js";
import { briefError } from "./editVideoAutoEditJob.js";

// Captions and topic labels for a video the card rendered, by mulmorecast: the source transcript moved onto the
// edited video's clock, then makeCaptionsFor on the edited video. What touches the disk or runs a command is a tool.

export interface CaptionTools {
  /** Commands captions need that this machine does not have. */
  missingCommands: () => string[];
  /** The transcript at this path, or null when there is none. */
  readTranscript: (transcriptPath: string) => Promise<Transcript | null>;
  writeTranscript: (transcriptPath: string, transcript: Transcript) => Promise<void>;
  /** Removes these files; one that is not there is not an error. */
  removeFiles: (filePaths: readonly string[]) => Promise<void>;
  /** Words the captions and burns them into a copy of the video; stops once `signal` aborts. */
  makeCaptions: (videoPath: string, signal: AbortSignal) => Promise<{ videoPath: string; srtPath: string }>;
}

/** The render the captions are for: the source, the edited video, and the segments it played, as it planned them. */
export interface RenderedEdit {
  sourcePath: string;
  editedPath: string;
  segments: readonly PlannedSegment[];
  frameRate: FrameRate;
}

const outputsOf = (videoPath: string) => buildOutputPaths(videoPath, path.dirname(videoPath));
const transcriptOf = (videoPath: string): string => outputsOf(videoPath).transcript;

/**
 * What a caption run writes beside the edited video, and a copy left from an earlier render would be of another edit.
 * The words (`captions.json`) stay: mulmorecast reuses hand-fixed words made from the same transcript and sets aside
 * those made from another, so removing them would only lose a fix.
 */
export const captionFilesOf = (editedPath: string): string[] => {
  const outputs = outputsOf(editedPath);
  return [outputs.transcript, outputs.captions, outputs.captionedVideo];
};

/** What burning saved words again rewrites: never the words or the transcript they were made from. */
const burnedFilesOf = (editedPath: string): string[] => {
  const outputs = outputsOf(editedPath);
  return [outputs.captions, outputs.captionedVideo];
};

async function caption(edit: RenderedEdit, signal: AbortSignal, tools: CaptionTools): Promise<CaptionsOutcome> {
  const transcript = await tools.readTranscript(transcriptOf(edit.sourcePath));
  if (transcript === null) return { state: "noTranscript" };
  await tools.writeTranscript(transcriptOf(edit.editedPath), remapTranscriptToSegments(transcript, edit.segments, edit.frameRate));
  signal.throwIfAborted();
  return { state: "done", ...(await tools.makeCaptions(edit.editedPath, signal)) };
}

async function removeQuietly(filePaths: readonly string[], tools: CaptionTools): Promise<void> {
  try {
    await tools.removeFiles(filePaths);
  } catch {
    // The outcome already says the captions did not finish; a file that would not go does not change that.
  }
}

async function failedOrCancelled(error: unknown, files: readonly string[], signal: AbortSignal, tools: CaptionTools): Promise<CaptionsOutcome> {
  await removeQuietly(files, tools);
  return signal.aborted ? { state: "cancelled" } : { state: "failed", error: briefError(error) };
}

/** Burns the saved (fixed) words into the copy again; mulmorecast reuses them without the text model. */
export async function burnAgain(editedPath: string, signal: AbortSignal, tools: CaptionTools): Promise<CaptionsOutcome> {
  const files = burnedFilesOf(editedPath);
  try {
    await tools.removeFiles(files);
    signal.throwIfAborted();
    return { state: "done", ...(await tools.makeCaptions(editedPath, signal)) };
  } catch (error) {
    return failedOrCancelled(error, files, signal, tools);
  }
}

/** Captions for the edited video. Whatever the outcome, no burned copy, srt or edited transcript of an earlier render, or a half-made one, is left. */
export async function captionsFor(edit: RenderedEdit, signal: AbortSignal, tools: CaptionTools): Promise<CaptionsOutcome> {
  const files = captionFilesOf(edit.editedPath);
  try {
    await tools.removeFiles(files);
    const missing = tools.missingCommands();
    if (missing.length > 0) return { state: "unavailable", missing };
    return await caption(edit, signal, tools);
  } catch (error) {
    return failedOrCancelled(error, files, signal, tools);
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
  removeFiles: async (filePaths) => {
    await Promise.all(filePaths.map((filePath) => rm(filePath, { force: true })));
  },
  makeCaptions: async (videoPath, signal) => {
    const { paths } = await makeCaptionsFor({ inputPath: videoPath, outputDir: path.dirname(videoPath) }, builtinToolkit(runUntil(signal)));
    return { videoPath: paths.videoPath, srtPath: paths.srtPath };
  },
};
