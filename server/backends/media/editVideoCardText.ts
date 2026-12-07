import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isRecord } from "../../../common/isRecord.js";
import { cardTextAss, type VideoSize } from "../../../plugins/editVideo/cardTextAss.js";
import type { TimedText } from "../../../plugins/editVideo/edit.js";
import { runUntil } from "./abortableRunner.js";

// The editVideo card's text over the video, burned into a rendered edit by a second ffmpeg pass with the `ass` filter.

/** The ASS file's name inside its own temp dir: run from there, the filter argument holds no path to escape. */
const CARD_TEXT_FILE = "card-text.ass";
/** mulmorecast's own encoding, so the text pass does not change how the result looks; the sound is copied as is. */
const TEXT_PASS_ENCODING = ["-c:v", "libx264", "-crf", "20", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart"];

const isDimension = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0;

/** The first video stream's size from `ffprobe -of json`, or null when the answer has none. */
export function videoSizeFrom(probe: unknown): VideoSize | null {
  const stream: unknown = isRecord(probe) && Array.isArray(probe.streams) ? probe.streams[0] : undefined;
  if (!isRecord(stream) || !isDimension(stream.width) || !isDimension(stream.height)) return null;
  return { width: stream.width, height: stream.height };
}

async function probeSize(videoPath: string, signal: AbortSignal): Promise<VideoSize> {
  const args = ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", videoPath];
  const size = videoSizeFrom(JSON.parse(await runUntil(signal)("ffprobe", args)));
  if (size === null) throw new Error(`ffprobe found no video size in ${videoPath}`);
  return size;
}

/** Burns the texts into `inputPath`, writing `outputPath`; stops once `signal` aborts. */
export async function burnCardTexts(inputPath: string, outputPath: string, texts: readonly TimedText[], signal: AbortSignal): Promise<void> {
  const size = await probeSize(inputPath, signal);
  const dir = await mkdtemp(path.join(tmpdir(), "mulmoterminal-card-text-"));
  try {
    await writeFile(path.join(dir, CARD_TEXT_FILE), cardTextAss(texts, size), "utf8");
    const args = ["-y", "-nostdin", "-i", inputPath, "-vf", `ass=${CARD_TEXT_FILE}`, ...TEXT_PASS_ENCODING, outputPath];
    await runUntil(signal, dir)("ffmpeg", args);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
