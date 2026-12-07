import { DEFAULT_SPEED, MAX_CLIPS, readVideoEdit, type Clip, type VideoEdit } from "./edit.js";
import { TIME_STEPS_PER_S, snapTime } from "./clipEditing.js";
import { clipLength, clipOffsets } from "./timeline.js";

// The card's edits by a span of the source, as a transcript line gives one: cut what plays it, or play it again. Like
// clipEditing, each result is read again through readVideoEdit, a span that names nothing changes nothing, and the
// timed text is never touched.

/** A piece shorter than this is a rounding remainder, not something to play. */
const SLIVER_S = 0.01;
// A piece of exactly a sliver comes out of the subtraction a hair short (54.4 - 54.39 is 0.00999…): it is still one.
const FLOAT_TOLERANCE_S = 1e-9;
const atLeastSliver = (length_s: number): boolean => length_s >= SLIVER_S - FLOAT_TOLERANCE_S;

interface Span {
  start: number;
  end: number;
}

const usableSpan = (start: number, end: number): Span | null => {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const span = { start: snapTime(start), end: snapTime(end) };
  return atLeastSliver(span.end - span.start) ? span : null;
};

const longEnough = (clip: Clip): boolean => atLeastSliver(clip.end - clip.start);

function reread(edit: VideoEdit, clips: Clip[]): VideoEdit {
  const read = readVideoEdit({ ...edit, clips });
  return read.ok ? read.edit : edit;
}

/** What is left of a clip with the span taken out: nothing, one piece or two, each at the clip's speed. */
const without = (clip: Clip, span: Span): Clip[] =>
  clip.start < span.end && span.start < clip.end
    ? [
        { ...clip, end: Math.min(clip.end, span.start) },
        { ...clip, start: Math.max(clip.start, span.end) },
      ].filter(longEnough)
    : [clip];

/** The span cut from every clip that plays it; never the last of the edit, since an edit with no clip plays nothing. */
export function cutSpan(edit: VideoEdit, start: number, end: number): VideoEdit {
  const span = usableSpan(start, end);
  if (!span) return edit;
  const clips = edit.clips.flatMap((clip) => without(clip, span));
  return clips.length === 0 || clips.length > MAX_CLIPS ? edit : reread(edit, clips);
}

/** The parts of the span no clip plays, in source order. */
const unplayed = (clips: readonly Clip[], span: Span): Span[] =>
  clips
    .reduce<Span[]>((left, clip) => left.flatMap((part) => without({ ...part, speed: DEFAULT_SPEED }, clip)), [span])
    .map(({ start, end }) => ({ start, end }));

/** Where a piece goes: after the clip that ends closest before it in the source, else before the first. */
function placeFor(clips: readonly Clip[], piece: Span): number {
  const before = clips.reduce<number | null>((best, clip, at) => {
    if (clip.end > piece.start) return best;
    const bestClip = best === null ? undefined : clips[best];
    return bestClip === undefined || clip.end >= bestClip.end ? at : best;
  }, null);
  return before === null ? 0 : before + 1;
}

interface Placed {
  clip: Clip;
  restored: boolean;
}

/** A restored piece joined to the neighbour it meets or overlaps in the source at the same speed. Two clips the user
 *  left side by side stay two: a split is a decision, and only what this restore put in is joined. */
const joined = (placed: readonly Placed[]): Clip[] =>
  placed
    .reduce<Placed[]>((out, each) => {
      const last = out.at(-1);
      const meets =
        last !== undefined &&
        (last.restored || each.restored) &&
        last.clip.speed === each.clip.speed &&
        each.clip.start >= last.clip.start &&
        each.clip.start <= last.clip.end + SLIVER_S;
      return meets ? [...out.slice(0, -1), { clip: { ...last.clip, end: Math.max(last.clip.end, each.clip.end) }, restored: true }] : [...out, each];
    }, [])
    .map((each) => each.clip);

/** The span played again: each part no clip plays goes in beside its neighbour in the source, at normal speed. */
export function restoreSpan(edit: VideoEdit, start: number, end: number): VideoEdit {
  const span = usableSpan(start, end);
  if (!span) return edit;
  const pieces = unplayed(edit.clips, span).filter((piece) => atLeastSliver(piece.end - piece.start));
  if (pieces.length === 0) return edit;
  const placed = pieces.reduce<Placed[]>(
    (all, piece) => {
      const at = placeFor(
        all.map((each) => each.clip),
        piece,
      );
      return [...all.slice(0, at), { clip: { ...piece, speed: DEFAULT_SPEED }, restored: true }, ...all.slice(at)];
    },
    edit.clips.map((clip) => ({ clip, restored: false })),
  );
  const clips = joined(placed);
  return clips.length > MAX_CLIPS ? edit : reread(edit, clips);
}

const STEP_S = 1 / TIME_STEPS_PER_S;
// Floating point puts 12.3 * 100 just under 1230; a hair of tolerance keeps it on its own step.
const STEP_TOLERANCE = 1e-6;

/** The source span a piece of the edit plays. The edit holds source times in steps of 0.01 s, so each end lands on the
 *  nearest step: off by at most half a step of the source, which a slow clip stretches (0.25x: 0.02 s of the edit). A
 *  piece shorter than a step would round to nothing, so it cuts the one step it starts in instead. */
function coveringSpan(clip: Clip, offset: number, from: number, to: number): Span | null {
  const outputStart = Math.max(from, offset);
  const outputEnd = Math.min(to, offset + clipLength(clip));
  if (outputEnd <= outputStart) return null;
  const sourceStart = clip.start + (outputStart - offset) * clip.speed;
  const start = snapTime(sourceStart);
  const end = snapTime(clip.start + (outputEnd - offset) * clip.speed);
  return end > start ? { start, end } : stepAround(sourceStart);
}

/** The step of the source a time falls in. The time is inside the clip, so the step always overlaps it, even where both
 *  ends of a short range round to the clip's end. */
function stepAround(sourceTime: number): Span {
  const start = Math.floor(sourceTime * TIME_STEPS_PER_S + STEP_TOLERANCE) / TIME_STEPS_PER_S;
  return { start, end: snapTime(start + STEP_S) };
}

/** The part of the edit from `from` to `to`, in the edit's time, cut from the clips that play it there. The range is a
 *  place in the edit, not in the source: a clip playing the same source elsewhere keeps it. Never the last clip. */
export function cutOutputRange(edit: VideoEdit, from: number, to: number): VideoEdit {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return edit;
  const offsets = clipOffsets(edit.clips);
  const clips = edit.clips.flatMap((clip, index) => {
    const span = coveringSpan(clip, offsets[index] ?? 0, from, to);
    return span ? without(clip, span) : [clip];
  });
  const unchanged = clips.length === edit.clips.length && clips.every((clip, index) => clip === edit.clips[index]);
  if (unchanged || clips.length === 0 || clips.length > MAX_CLIPS) return edit;
  return reread(edit, clips);
}
