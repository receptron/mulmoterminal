import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { EventEmitter } from "node:events";
import type { Readable } from "node:stream";
import type { Express, Request, Response } from "express";
import { diagnoseBinary } from "../../infra/process/has-binary.js";
import { PEAKS_PER_SECOND, WAVEFORM_ROUTE, type Waveform } from "../../../plugins/editVideo/waveform.js";
import { DECODE_SAMPLE_RATE, cacheOf, createPeakAccumulator, freshWaveform, type SourceStamp, type WaveformCache } from "./waveformPeaks.js";
import { existingVideo } from "./videoFile.js";

// The audio waveform the editVideo card draws under its clips. ffmpeg decodes the audio once per video, as a stream
// folded into peaks, and the peaks are kept beside the video as `<file name>.waveform.json`, as mulmorecast keeps the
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

/** Starts ffmpeg with its audio on stdout and its messages on stderr; a parameter so a spec can stand in for it. */
export type LaunchDecoder = (command: string, args: string[]) => DecoderProcess;

/** What the decode uses of the child process. */
export interface DecoderProcess extends EventEmitter {
  stdout: Readable;
  stderr: Readable;
  kill: (signal: NodeJS.Signals) => boolean;
}

const launchFfmpeg: LaunchDecoder = (command, args) => spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });

export function decodePeaks(ffmpeg: string, videoPath: string, launch: LaunchDecoder = launchFfmpeg): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const peaks = createPeakAccumulator();
    const args = ["-nostdin", "-v", "error", "-i", videoPath, "-vn", "-ac", "1", "-ar", String(DECODE_SAMPLE_RATE), "-f", "s16le", "-"];
    const child = launch(ffmpeg, args);
    const log = { tail: "", settled: false };
    const timer = setTimeout(() => child.kill("SIGKILL"), DECODE_TIMEOUT_MS);
    // The process and either pipe can each fail; the first outcome wins and the child is not left running.
    const settle = (outcome: number[] | Error) => {
      if (log.settled) return;
      log.settled = true;
      clearTimeout(timer);
      if (outcome instanceof Error) {
        child.kill("SIGKILL");
        reject(outcome);
      } else resolve(outcome);
    };
    child.stdout.on("data", (chunk: Buffer) => peaks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => (log.tail = (log.tail + chunk.toString()).slice(-STDERR_KEPT_CHARS)));
    const fail = (error: Error) => {
      settle(error);
    };
    child.on("error", fail);
    child.stdout.on("error", fail);
    child.stderr.on("error", fail);
    child.on("close", (code: number | null, signal: NodeJS.Signals | null) => {
      const ended = signal ?? `exit ${code}`;
      settle(code === 0 ? peaks.finish() : new Error(`ffmpeg could not decode the audio (${ended}): ${log.tail.trim() || "no message"}`));
    });
  });
}

function decodeWithFfmpeg(videoPath: string): Promise<number[]> {
  const ffmpeg = ffmpegPath();
  return ffmpeg === null ? Promise.reject(new Error("this machine has no ffmpeg")) : decodePeaks(ffmpeg, videoPath);
}

const FFMPEG: WaveformDecoder = { available: () => ffmpegPath() !== null, decode: decodeWithFfmpeg };

/** Named after the whole file name, extension included: `a.mp4` and `a.mov` each keep their own. */
export const waveformPathOf = (videoPath: string): string => `${videoPath}.waveform.json`;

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

/** A decode, or how it failed, for the video as it was when the decode began. */
type Computation = { state: "working"; source: SourceStamp } | { state: "failed"; source: SourceStamp; error: string };

const sameSource = (one: SourceStamp, other: SourceStamp): boolean => one.name === other.name && one.size === other.size && one.mtimeMs === other.mtimeMs;

async function stampOf(videoPath: string): Promise<SourceStamp> {
  const { size, mtimeMs } = await stat(videoPath);
  return { name: path.basename(videoPath), size, mtimeMs };
}

interface Answer {
  status: number;
  body: unknown;
}

export type CacheWriter = (videoPath: string, cache: WaveformCache) => Promise<void>;

export function createWaveforms(decoder: WaveformDecoder, write: CacheWriter = writeCache) {
  const computing = new Map<string, Computation>();
  const remembered = new Map<string, WaveformCache>();
  const writes = new Map<string, Promise<void>>();

  const remember = (videoPath: string, cache: WaveformCache) => {
    remembered.delete(videoPath);
    remembered.set(videoPath, cache);
    const oldest = remembered.keys().next().value;
    if (remembered.size > MAX_REMEMBERED && oldest !== undefined) remembered.delete(oldest);
  };

  /** Cache writes of one video, one after another: a write starts only after the one before it has landed. */
  function inTurn(videoPath: string, task: () => Promise<void>): Promise<void> {
    const turn = (writes.get(videoPath) ?? Promise.resolve()).then(task);
    const settled = turn.catch(() => undefined);
    writes.set(videoPath, settled);
    void settled.then(() => {
      if (writes.get(videoPath) === settled) writes.delete(videoPath);
    });
    return turn;
  }

  /** One decode per video as it is now. A decode that a newer one replaced writes nothing: its peaks are of an older
   *  video. Kept on disk, or in memory when the folder cannot be written; a failure is said once. */
  async function compute(videoPath: string, computation: Computation): Promise<void> {
    const owns = () => computing.get(videoPath) === computation;
    try {
      const cache = cacheOf({ peaksPerSecond: PEAKS_PER_SECOND, peaks: await decoder.decode(videoPath) }, computation.source);
      // Ownership is asked in turn, right before the write: a newer decode's write can only come after this one.
      await inTurn(videoPath, async () => {
        if (!owns()) return;
        await write(videoPath, cache).catch(() => remember(videoPath, cache));
        if (owns()) computing.delete(videoPath);
      });
    } catch (error) {
      if (owns()) computing.set(videoPath, { state: "failed", source: computation.source, error: errorText(error) });
    }
  }

  const known = async (videoPath: string, source: SourceStamp): Promise<Waveform | null> =>
    freshWaveform(await readCache(videoPath), source) ?? freshWaveform(remembered.get(videoPath), source);

  /** What the card is told about a decode of this video as it is now; null when none is, or one was of an older video. */
  function progress(videoPath: string, source: SourceStamp): Answer | null {
    const running = computing.get(videoPath);
    if (!running || !sameSource(running.source, source)) return null;
    if (running.state === "working") return { status: 202, body: { state: "working" } };
    computing.delete(videoPath);
    return { status: 422, body: { error: running.error } };
  }

  async function answer(videoPath: string): Promise<Answer> {
    const source = await stampOf(videoPath);
    const waveform = await known(videoPath, source);
    if (waveform) return { status: 200, body: waveform };
    const reported = progress(videoPath, source);
    if (reported) return reported;
    if (!decoder.available()) return { status: 503, body: { error: "this machine has no ffmpeg, which the waveform needs" } };
    const computation: Computation = { state: "working", source };
    computing.set(videoPath, computation);
    void compute(videoPath, computation);
    return { status: 202, body: { state: "working" } };
  }

  return { answer };
}

export function mountEditVideoWaveformRoute(app: Express, decoder: WaveformDecoder = FFMPEG): void {
  const waveforms = createWaveforms(decoder);
  app.get(WAVEFORM_ROUTE, async (req: Request, res: Response) => {
    const videoPath = await existingVideo(req.query.videoPath);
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
