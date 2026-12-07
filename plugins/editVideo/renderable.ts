import { DEFAULT_SPEED, MAX_TIME_S, type Clip } from "./edit.js";

// Whether the card can render an edit itself, and what of the source that keeps. mulmorecast renders kept ranges of the
// source in source order at normal speed, each frame at most once, so an edit qualifies only when its clips do. Pure.

/** Seconds of the source, as mulmorecast's `TimeRange` has them. */
export interface SourceRange {
  start_s: number;
  end_s: number;
}

/** Why an edit cannot be rendered here: a clip at another speed, or clips out of source order or overlapping. */
export type NotRenderable = "speed" | "order" | "empty";

export type Renderable = { ok: true; ranges: SourceRange[] } | { ok: false; reason: NotRenderable };

/** Clip times are hundredths; a clip starting where the one before ends is not an overlap however the sum rounds. */
const TOUCHING_S = 1e-6;

export function renderableRanges(clips: readonly Clip[]): Renderable {
  if (clips.length === 0) return { ok: false, reason: "empty" };
  if (clips.some((clip) => clip.speed !== DEFAULT_SPEED)) return { ok: false, reason: "speed" };
  const inOrder = clips.every((clip, index) => index === 0 || clip.start >= (clips[index - 1]?.end ?? 0) - TOUCHING_S);
  if (!inOrder) return { ok: false, reason: "order" };
  const ranges = clips.reduce<SourceRange[]>((merged, clip) => {
    const last = merged.at(-1);
    if (last && clip.start <= last.end_s + TOUCHING_S) return [...merged.slice(0, -1), { start_s: last.start_s, end_s: clip.end }];
    return [...merged, { start_s: clip.start, end_s: clip.end }];
  }, []);
  return { ok: true, ranges };
}

/** The parts of the source the ranges leave out, up to the longest source an edit can name. */
export function cutsOutside(ranges: readonly SourceRange[]): SourceRange[] {
  const ends = [...ranges.map((range) => range.start_s), MAX_TIME_S];
  return ends.map((end_s, index) => ({ start_s: index === 0 ? 0 : (ranges[index - 1]?.end_s ?? 0), end_s })).filter((cut) => cut.end_s > cut.start_s);
}
