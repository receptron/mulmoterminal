import { isRecord } from "../../common/isRecord.js";
import { MAX_TIME_S, type Clip } from "./edit.js";

// The audio's loudness over the source, as the server computes it once per video, and the part a clip bar draws. Pure.

/** Read the waveform of a video (GET, `?videoPath=`): 200 with a `Waveform`, 202 while it is computed. */
export const WAVEFORM_ROUTE = "/api/plugin/editVideo/waveform";

export const PEAKS_PER_SECOND = 25;
/** A peak is the loudest sample in its slice of the source, as a whole number from silence to full scale. */
export const PEAK_FULL_SCALE = 100;
const MAX_PEAKS = MAX_TIME_S * PEAKS_PER_SECOND;
/** A long clip is pooled down to this many columns: more than a bar is pixels wide gains nothing. */
export const MAX_COLUMNS = 400;

export interface Waveform {
  peaksPerSecond: number;
  peaks: number[];
}

const isPeak = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) <= PEAK_FULL_SCALE;

export function isWaveform(value: unknown): value is Waveform {
  if (!isRecord(value) || !Array.isArray(value.peaks)) return false;
  return value.peaksPerSecond === PEAKS_PER_SECOND && value.peaks.length <= MAX_PEAKS && value.peaks.every(isPeak);
}

/** Each peak as a share of the loudest in the whole video, so a quiet recording still shows its shape. */
export function scaledPeaks(waveform: Waveform): number[] {
  const loudest = waveform.peaks.reduce((most, peak) => Math.max(most, peak), 0);
  return waveform.peaks.map((peak) => (loudest === 0 ? 0 : peak / loudest));
}

/** The peaks of the source a clip plays, pooled by their maximum to at most `maxColumns`, so no peak is averaged away. */
export function clipColumns(scaled: readonly number[], peaksPerSecond: number, clip: Clip, maxColumns = MAX_COLUMNS): number[] {
  const first = Math.max(0, Math.floor(clip.start * peaksPerSecond));
  const last = Math.min(scaled.length, Math.ceil(clip.end * peaksPerSecond));
  const span = scaled.slice(first, Math.max(first, last));
  if (span.length <= maxColumns) return span;
  return Array.from({ length: maxColumns }, (_, column) => {
    const from = Math.floor((column * span.length) / maxColumns);
    const to = Math.floor(((column + 1) * span.length) / maxColumns);
    return span.slice(from, to).reduce((most, peak) => Math.max(most, peak), 0);
  });
}

export interface WaveformShape {
  viewBox: string;
  d: string;
}

/** One bar per column, centred on the middle line, in a box a column wide and one high; null when nothing is audible. */
export function waveformShape(columns: readonly number[]): WaveformShape | null {
  if (!columns.some((level) => level > 0)) return null;
  const bars = columns.map((level, x) => (level > 0 ? `M${x} ${round((1 - level) / 2)}h1V${round((1 + level) / 2)}h-1Z` : "")).filter(Boolean);
  return { viewBox: `0 0 ${columns.length} 1`, d: bars.join("") };
}

const DECIMALS = 1000;
const round = (value: number): number => Math.round(value * DECIMALS) / DECIMALS;
