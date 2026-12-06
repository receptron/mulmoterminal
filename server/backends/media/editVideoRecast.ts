import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { DEFAULT_CUT_OPTIONS, parseTranscriptJson, planEdit, type Transcript } from "mulmorecast";
import { CLAUDE_CWD } from "../../config/env.js";
import { expandTilde } from "../../files/pathContainment.js";
import { runExecutableCommand, shellQuoteFor } from "../../infra/process/shell-quote.js";
import { transcriptionModelName } from "./whisper.js";
import { autoCutClips } from "../../../plugins/editVideo/autoCut.js";
import { executeEditVideo, type AutoCut, type RecastTools } from "../../../plugins/editVideo/execute.js";

/** Far above the JSON of hours of talk with word timings; a file past it is not a transcript. */
const MAX_TRANSCRIPT_BYTES = 64 * 1024 * 1024;

const onDisk = (filePath: string): string => expandTilde(filePath, os.homedir());

/** The model voice input uses, in the same workspace folder, so one download serves both. */
export const transcriptionModelDir = (): string => path.join(CLAUDE_CWD, "models");
const transcriptionModelPath = (): string => path.join(transcriptionModelDir(), `ggml-${transcriptionModelName()}.bin`);

export async function readTranscript(transcriptPath: string): Promise<Transcript> {
  const filePath = onDisk(transcriptPath);
  const { size } = await stat(filePath);
  if (size > MAX_TRANSCRIPT_BYTES) throw new Error(`${filePath} is ${size} bytes, more than a transcript`);
  return parseTranscriptJson(await readFile(filePath, "utf8"));
}

export async function autoCut(videoPath: string, transcript: Transcript | undefined): Promise<AutoCut> {
  const plan = await planEdit(onDisk(videoPath), DEFAULT_CUT_OPTIONS, transcript);
  return { clips: autoCutClips(plan.frameRanges, plan.timeline.frameRate), sourceDuration_s: plan.originalDuration_s, fillerCuts: plan.fillerCuts.length };
}

// The CLI of the mulmorecast this server loads, run by this server's node: no download, and the same version.
const mulmorecastCli = (): string => path.join(path.dirname(createRequire(import.meta.url).resolve("mulmorecast")), "cli.js");

function transcribeCommand(videoPath: string): string {
  const quote = shellQuoteFor(process.platform);
  const video = onDisk(videoPath);
  const model = transcriptionModelPath();
  return [
    runExecutableCommand(process.execPath, process.platform),
    quote(mulmorecastCli()),
    "transcribe",
    quote(video),
    quote(path.dirname(video)),
    "--model",
    quote(model),
  ].join(" ");
}

export const MULMORECAST_TOOLS: RecastTools = { readTranscript, autoCut, transcribeCommand };

export const executeWithMulmorecast = (args: unknown) => executeEditVideo(args, MULMORECAST_TOOLS);
