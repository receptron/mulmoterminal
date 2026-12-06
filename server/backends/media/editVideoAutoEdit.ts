import { access, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { buildOutputPaths, builtinToolkit, transcribeVideo } from "mulmorecast";
import { isRecord } from "../../../common/isRecord.js";
import { expandTilde, realpathOr } from "../../files/pathContainment.js";
import { hasBinary } from "../../infra/process/has-binary.js";
import {
  AUTO_EDIT_MODES,
  AUTO_EDIT_ROUTE,
  TRANSCRIPT_LINE_ROUTE,
  type AutoEditMode,
  type AutoEditStart,
  type TranscriptLineFix,
} from "../../../plugins/editVideo/autoEditStatus.js";
import { MAX_PATH_LENGTH } from "../../../plugins/retouchPhoto/imagePath.js";
import { correctLine } from "../../../plugins/editVideo/transcriptCorrection.js";
import { transcriptLines } from "../../../plugins/editVideo/transcript.js";
import { autoCut, readTranscript, transcriptionModelDir } from "./editVideoRecast.js";
import { isTranscriptionModelReady, transcriptionModelName } from "./whisper.js";
import { createAutoEditJobs, type AutoEditTools } from "./editVideoAutoEditJob.js";

// The routes behind the card's automatic edit: start a job and read its status, and write a corrected transcript line.
// The card is same-origin code, which can already read any file through the file routes; these take an absolute path
// as the file grant does, and touch only the video given and the transcript mulmorecast keeps beside it.

/** whisper's language codes are short; "auto" asks it to detect the language. */
const LANGUAGE_CODE = /^[a-z]{2,3}$|^[a-z]{2,3}-[A-Za-z]{2,4}$/u;
const isLanguage = (value: unknown): value is string => typeof value === "string" && (value === "auto" || LANGUAGE_CODE.test(value));
const TRANSCRIPT_SUFFIX = ".transcript.json";

const COMMANDS: Record<AutoEditMode, string[]> = { full: ["ffmpeg", "ffprobe", "whisper-cli"], cut: ["ffmpeg", "ffprobe"] };

const exists = async (filePath: string): Promise<boolean> => {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
};

/** Where mulmorecast keeps a video's transcript: beside the video, as `transcribe <video> <its folder>` writes it. */
const transcriptPathOf = (videoPath: string): string => buildOutputPaths(videoPath, path.dirname(videoPath)).transcript;

async function transcribe(videoPath: string, language: string): Promise<string> {
  const toolkit = builtinToolkit(undefined, { model: transcriptionModelName(), modelDir: transcriptionModelDir(), language });
  const written = await transcribeVideo({ inputPath: videoPath, outputDir: path.dirname(videoPath) }, toolkit);
  return written.transcriptPath;
}

const TOOLS: AutoEditTools = {
  missingCommands: (mode) => COMMANDS[mode].filter((command) => !hasBinary(command)),
  modelReady: isTranscriptionModelReady,
  existingTranscript: async (videoPath) => {
    const transcriptPath = transcriptPathOf(videoPath);
    return (await exists(transcriptPath)) ? transcriptPath : null;
  },
  transcribe,
  readTranscript,
  autoCut,
};

const jobs = createAutoEditJobs(TOOLS);

/** An absolute path (or `~/`) to a file that exists, as its real path: one video, one job, however it is spelled. */
async function existingFile(raw: unknown): Promise<string | null> {
  if (typeof raw !== "string" || raw === "" || raw.length > MAX_PATH_LENGTH) return null;
  const expanded = expandTilde(raw, os.homedir());
  if (!path.isAbsolute(expanded) || !(await exists(expanded))) return null;
  return realpathOr(expanded);
}

async function readStart(body: unknown): Promise<AutoEditStart | string> {
  if (!isRecord(body)) return "the body must be an object";
  const videoPath = await existingFile(body.videoPath);
  if (videoPath === null) return "`videoPath` must be an absolute path to a video that exists";
  const mode = AUTO_EDIT_MODES.find((each) => each === body.mode);
  if (mode === undefined) return `\`mode\` must be one of ${AUTO_EDIT_MODES.join(", ")}`;
  if (!isLanguage(body.language)) return "`language` must be a language code or auto";
  return { videoPath, mode, language: body.language };
}

async function readFix(body: unknown): Promise<TranscriptLineFix | string> {
  if (!isRecord(body)) return "the body must be an object";
  const transcriptPath = await existingFile(body.transcriptPath);
  if (transcriptPath === null || !transcriptPath.endsWith(TRANSCRIPT_SUFFIX))
    return `\`transcriptPath\` must be an absolute path to a ${TRANSCRIPT_SUFFIX} that exists`;
  const { start, end, was, text } = body;
  if (typeof start !== "number" || typeof end !== "number" || typeof was !== "string" || typeof text !== "string")
    return "`start`, `end`, `was` and `text` are required";
  return { transcriptPath, start, end, was, text };
}

/** The transcript replaced as a whole: written beside it, then moved over it, so a reader never sees half a file. */
async function writeTranscript(transcriptPath: string, json: string): Promise<void> {
  const temporary = `${transcriptPath}.${process.pid}.tmp`;
  await writeFile(temporary, json, "utf8");
  await rename(temporary, transcriptPath);
}

async function fixLine(fix: TranscriptLineFix): Promise<{ status: number; body: unknown }> {
  const corrected = correctLine(await readTranscript(fix.transcriptPath), fix);
  if (corrected === null) return { status: 422, body: { error: "no line of the transcript is at those times with that text, or the text cannot replace it" } };
  await writeTranscript(fix.transcriptPath, `${JSON.stringify(corrected, null, 2)}\n`);
  return { status: 200, body: { transcriptPath: fix.transcriptPath, transcript: transcriptLines(corrected) } };
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export function mountEditVideoAutoEditRoutes(app: Express): void {
  app.post(AUTO_EDIT_ROUTE, async (req: Request, res: Response) => {
    const start = await readStart(req.body);
    if (typeof start === "string") {
      res.status(400).json({ error: start });
      return;
    }
    try {
      res.json(await jobs.start(start));
    } catch (error) {
      res.status(500).json({ error: `could not start the edit of ${start.videoPath}: ${errorText(error)}` });
    }
  });

  app.get(AUTO_EDIT_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingFile(req.query.videoPath);
    if (videoPath === null) {
      res.status(400).json({ error: "`videoPath` must be an absolute path to a video that exists" });
      return;
    }
    res.json(jobs.status(videoPath));
  });

  app.post(TRANSCRIPT_LINE_ROUTE, async (req: Request, res: Response) => {
    const fix = await readFix(req.body);
    if (typeof fix === "string") {
      res.status(400).json({ error: fix });
      return;
    }
    try {
      const answer = await fixLine(fix);
      res.status(answer.status).json(answer.body);
    } catch (error) {
      res.status(500).json({ error: `could not correct ${fix.transcriptPath}: ${errorText(error)}` });
    }
  });
}
