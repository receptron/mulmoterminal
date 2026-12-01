import type { Drawing } from "../drawVector/drawing.js";

// What a video of an animation holds: which moments become frames, when each is shown, how big it is, and its type.

export const VIDEO_FPS = 30;
/** The longer side's limit, so a large drawing records at a size every encoder takes. */
export const MAX_VIDEO_SIDE_PX = 1920;
/** Tried in order: the first the browser can record is used. */
export const WEBM_TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"] as const;
const MS_PER_S = 1000;
// 0.1 s at 30 fps is 3.0000000000000004 intervals in floating point; this keeps that at 3.
const INTERVAL_TOLERANCE = 1e-9;

export interface VideoFrame {
  /** The moment in the animation it shows, in seconds. */
  t: number;
  /** When it is shown, from the start of the video, in milliseconds. */
  atMs: number;
}

const positive = (value: number): boolean => Number.isFinite(value) && value > 0;

/** Every frame: one per `1 / fps` from 0, and the last exactly at `duration` so the final pose is in the video. */
export function videoFrames(duration: number, fps: number): VideoFrame[] {
  if (!positive(duration) || !positive(fps)) return [{ t: 0, atMs: 0 }];
  const intervals = Math.ceil(duration * fps - INTERVAL_TOLERANCE);
  return Array.from({ length: intervals + 1 }, (_unused, index) => {
    const t = Math.min(index / fps, duration);
    return { t, atMs: t * MS_PER_S };
  });
}

/** When the recording stops: the last frame held for one frame interval. */
export function videoEndMs(frames: readonly VideoFrame[], fps: number): number {
  const last = frames.at(-1)?.atMs ?? 0;
  return positive(fps) ? last + MS_PER_S / fps : last;
}

const even = (value: number): number => Math.max(2, 2 * Math.round(value / 2));

/** The video's pixel size: the drawing's own, its longer side at most `MAX_VIDEO_SIDE_PX`, both sides even. */
export function videoSize(drawing: Pick<Drawing, "width" | "height">): { width: number; height: number } {
  const longer = Math.max(drawing.width, drawing.height);
  const scale = positive(longer) ? Math.min(1, MAX_VIDEO_SIDE_PX / longer) : 1;
  const side = (value: number) => (positive(value) ? even(value * scale) : 2);
  return { width: side(drawing.width), height: side(drawing.height) };
}

/** The WebM type to record, or null when the browser can record none. */
export const pickWebmType = (isSupported: (type: string) => boolean): string | null => WEBM_TYPES.find((type) => isSupported(type)) ?? null;
