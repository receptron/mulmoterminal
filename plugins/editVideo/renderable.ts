import { DEFAULT_SPEED, type Clip } from "./edit.js";

// What the card renders: its clips as mulmorecast's `renderSegments` takes them, in play order, each at its speed.
// Pure.

/** A part of the source in seconds and the speed it plays at, as mulmorecast's `PlayedSegment` has it. */
export interface Segment {
  start_s: number;
  end_s: number;
  speed: number;
}

/** Why an edit cannot be rendered here. */
export type NotRenderable = "empty";

export type Renderable = { ok: true; segments: Segment[] } | { ok: false; reason: NotRenderable };

/** A clip that starts where the one before ended, at its speed, is the same stretch of the source: a split the user
 *  made, not a cut, so it renders as one segment with no join (and no fade) in it. */
const continues = (before: Segment | undefined, clip: Clip): before is Segment =>
  before !== undefined && before.speed === clip.speed && before.end_s === clip.start;

export function renderableSegments(clips: readonly Clip[]): Renderable {
  if (clips.length === 0) return { ok: false, reason: "empty" };
  const segments = clips.reduce<Segment[]>((joined, clip) => {
    const before = joined.at(-1);
    if (continues(before, clip)) return [...joined.slice(0, -1), { ...before, end_s: clip.end }];
    return [...joined, { start_s: clip.start, end_s: clip.end, speed: clip.speed }];
  }, []);
  return { ok: true, segments };
}

/** Whether the render keeps the source's clock: every segment at normal speed, each after the one before. Only
 *  then can the source's transcript be moved onto the rendered video. */
export const followsSource = (segments: readonly Segment[]): boolean =>
  segments.every((segment, index) => segment.speed === DEFAULT_SPEED && segment.start_s >= (segments[index - 1]?.end_s ?? 0));
