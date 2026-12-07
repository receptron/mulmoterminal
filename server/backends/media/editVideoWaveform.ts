import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Express, Request, Response } from "express";
import { diagnoseBinary } from "../../infra/process/has-binary.js";
import { PEAKS_PER_SECOND, WAVEFORM_ROUTE, type Waveform } from "../../../plugins/editVideo/waveform.js";
import { DECODE_SAMPLE_RATE, cacheOf, createPeakAccumulator, freshWaveform, type SourceStamp, type WaveformCache } from "./waveformPeaks.js";
import { existingFile } from "./videoFile.js";

// The audio waveform the editVideo card draws under its clips. ffmpeg decodes the audio once per video, as a stream
// folded into peaks, and the peaks are kept beside the video as `<name>.waveform.json`, as mulmorecast keeps the
// transcript. Decoding takes a while for a long video, so the first request starts it and the card asks again.

export interface WaveformDecoder {
  available: () => boolean;
  decode: (videoPath: string) => Promise<number[]>;
}

const DECODE_TIMEOUT_MS = 10 * 60 * 1000;
const STDERR_KEPT_CHARS = 2000;
/** A cache file past this is not ours: a full day of peaks as JSON is well under it. */
const MAX_CACHE_BYTES = 16 * 1024 * 1024;
/** Waveforms kept in memory when the video's folder cannot be written. */
const MAX_REMEMBERED = 32;

/** ffmpeg by the absolute path PATH leads to, so what is spawned is what was checked. */
function ffmpegPath(): string | null {
  const ffmpeg = diagnoseBinary("ffmpeg");
  return ffmpeg.kind === "ok" ? ffmpeg.path : null;
}

function decodeWithFfmpeg(videoPath: string): Promise<number[]> {
  const ffmpeg = ffmpegPath();
  if (ffmpeg === null) return Promise.reject(new Error("this machine has no ffmpeg"));
  return new Promise((resolve, reject) => {
    const peaks = createPeakAccumulator();
    const args = ["-nostdin", "-v", "error", "-i", videoPath, "-vn", "-ac", "1", "-ar", String(DECODE_SAMPLE_RATE), "-f", "s16le", "-"];
    const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] });
    const log = { tail: "" };
    const timer = setTimeout(() => child.kill("SIGKILL"), DECODE_TIMEOUT_MS);
    child.stdout.on("data", (chunk: Buffer) => peaks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => (log.tail = (log.tail + chunk.toString()).slice(-STDERR_KEPT_CHARS)));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const ended = signal ?? `exit ${code}`;
      if (code === 0) resolve(peaks.finish());
      else reject(new Error(`ffmpeg could not decode the audio (${ended}): ${log.tail.trim() || "no message"}`));
    });
  });
}

const FFMPEG: WaveformDecoder = { available: () => ffmpegPath() !== null, decode: decodeWithFfmpeg };

export const waveformPathOf = (videoPath: string): string => path.join(path.dirname(videoPath), `${path.parse(videoPath).name}.waveform.json`);

async function readCache(videoPath: string): Promise<unknown> {
  try {
    const cachePath = waveformPathOf(videoPath);
    if ((await stat(cachePath)).size > MAX_CACHE_BYTES) return null;
    return JSON.parse(await readFile(cachePath, "utf8"));
  } catch {
    return null;
  }
}

/** The cache replaced as a whole: written beside it, then moved over it, so a reader never sees half a file. */
async function writeCache(videoPath: string, cache: WaveformCache): Promise<void> {
  const cachePath = waveformPathOf(videoPath);
  const temporary = `${cachePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(cache)}\n`, "utf8");
    await rename(temporary, cachePath);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

type Computation = { state: "working" } | { state: "failed"; error: string };
interface Answer {
  status: number;
  body: unknown;
}

export function createWaveforms(decoder: WaveformDecoder) {
  const computing = new Map<string, Computation>();
  const remembered = new Map<string, WaveformCache>();

  const remember = (videoPath: string, cache: WaveformCache) => {
    remembered.delete(videoPath);
    remembered.set(videoPath, cache);
    const oldest = remembered.keys().next().value;
    if (remembered.size > MAX_REMEMBERED && oldest !== undefined) remembered.delete(oldest);
  };

  /** One decode per video: kept on disk, or in memory when the folder cannot be written; a failure is said once. */
  async function compute(videoPath: string, source: SourceStamp): Promise<void> {
    try {
      const cache = cacheOf({ peaksPerSecond: PEAKS_PER_SECOND, peaks: await decoder.decode(videoPath) }, source);
      await writeCache(videoPath, cache).catch(() => remember(videoPath, cache));
      computing.delete(videoPath);
    } catch (error) {
      computing.set(videoPath, { state: "failed", error: errorText(error) });
    }
  }

  const known = async (videoPath: string, source: SourceStamp): Promise<Waveform | null> =>
    freshWaveform(await readCache(videoPath), source) ?? freshWaveform(remembered.get(videoPath), source);

  async function answer(videoPath: string): Promise<Answer> {
    const { size, mtimeMs } = await stat(videoPath);
    const waveform = await known(videoPath, { size, mtimeMs });
    if (waveform) return { status: 200, body: waveform };
    const running = computing.get(videoPath);
    if (running?.state === "failed") computing.delete(videoPath);
    if (running?.state === "failed") return { status: 422, body: { error: running.error } };
    if (running) return { status: 202, body: { state: "working" } };
    if (!decoder.available()) return { status: 503, body: { error: "this machine has no ffmpeg, which the waveform needs" } };
    computing.set(videoPath, { state: "working" });
    void compute(videoPath, { size, mtimeMs });
    return { status: 202, body: { state: "working" } };
  }

  return { answer };
}

export function mountEditVideoWaveformRoute(app: Express, decoder: WaveformDecoder = FFMPEG): void {
  const waveforms = createWaveforms(decoder);
  app.get(WAVEFORM_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingFile(req.query.videoPath);
    if (videoPath === null) {
      res.status(400).json({ error: "`videoPath` must be an absolute path to a video that exists" });
      return;
    }
    try {
      const { status, body } = await waveforms.answer(videoPath);
      res.status(status).json(body);
    } catch (error) {
      res.status(500).json({ error: `could not read the waveform of ${videoPath}: ${errorText(error)}` });
    }
  });
}
