import { isRecord } from "../../../common/isRecord.js";
import { PEAK_FULL_SCALE, PEAKS_PER_SECOND, isWaveform, type Waveform } from "../../../plugins/editVideo/waveform.js";

// Decoded audio folded into peaks as it arrives, and whether a cached waveform still belongs to its video. Pure.

/** The audio is decoded to mono 16-bit samples at this rate: plenty for a loudness outline, small enough to stream. */
export const DECODE_SAMPLE_RATE = 8000;
const SAMPLES_PER_PEAK = DECODE_SAMPLE_RATE / PEAKS_PER_SECOND;
const BYTES_PER_SAMPLE = 2;
const SAMPLE_FULL_SCALE = 32768;
/** Bumped when the peaks would come out differently, so a cache from before is computed again. */
export const WAVEFORM_CACHE_VERSION = 1;

export interface PeakAccumulator {
  /** Little-endian 16-bit samples, split anywhere: a sample may be cut between two chunks. */
  push: (chunk: Uint8Array) => void;
  finish: () => number[];
}

export function createPeakAccumulator(samplesPerPeak = SAMPLES_PER_PEAK): PeakAccumulator {
  const peaks: number[] = [];
  const slice = { loudest: 0, samples: 0, carry: Buffer.alloc(0) };
  const close = () => {
    peaks.push(Math.min(PEAK_FULL_SCALE, Math.round((slice.loudest / SAMPLE_FULL_SCALE) * PEAK_FULL_SCALE)));
    slice.loudest = 0;
    slice.samples = 0;
  };
  const take = (sample: number) => {
    slice.loudest = Math.max(slice.loudest, Math.abs(sample));
    slice.samples += 1;
    if (slice.samples === samplesPerPeak) close();
  };
  return {
    push: (chunk) => {
      const bytes = slice.carry.length > 0 ? Buffer.concat([slice.carry, chunk]) : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      const whole = bytes.length - (bytes.length % BYTES_PER_SAMPLE);
      // A plain loop: an hour of audio is tens of millions of samples, and this runs once per sample.
      for (let offset = 0; offset < whole; offset += BYTES_PER_SAMPLE) take(bytes.readInt16LE(offset));
      slice.carry = Buffer.from(bytes.subarray(whole));
    },
    finish: () => {
      if (slice.samples > 0) close();
      return peaks;
    },
  };
}

/** The video a waveform was computed from. The folder is left out on purpose: a folder moved or copied with its
 *  videos keeps their waveforms. A cache renamed to another video's name is refused. */
export interface SourceStamp {
  name: string;
  size: number;
  mtimeMs: number;
}

export interface WaveformCache extends Waveform {
  version: number;
  source: SourceStamp;
}

export const cacheOf = (waveform: Waveform, source: SourceStamp): WaveformCache => ({ version: WAVEFORM_CACHE_VERSION, source, ...waveform });

/** The cached waveform when it was computed, by this version, from the video as it is now; null otherwise. */
export function freshWaveform(cache: unknown, source: SourceStamp): Waveform | null {
  if (!isRecord(cache) || cache.version !== WAVEFORM_CACHE_VERSION || !isRecord(cache.source)) return null;
  const { name, size, mtimeMs } = cache.source;
  if (name !== source.name || size !== source.size || mtimeMs !== source.mtimeMs) return null;
  const waveform = { peaksPerSecond: cache.peaksPerSecond, peaks: cache.peaks };
  return isWaveform(waveform) ? waveform : null;
}
