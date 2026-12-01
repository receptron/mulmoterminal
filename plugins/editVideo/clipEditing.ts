import { MAX_CLIPS, MAX_TIME_S, readVideoEdit, type Clip, type VideoEdit } from "./edit.js";
import { locate } from "./timeline.js";

// The card's edits to an edit's clips. Each result is read again through readVideoEdit, so the card never holds what
// the agent's call could not have produced. An index or time that names nothing changes nothing. The timed text is
// never touched: its times are on the edited timeline, and moving it is the text editor's decision.

/** The shortest a trim or a split leaves a clip, in seconds of the source. */
export const MIN_CLIP_LENGTH_S = 0.1;
/** Times are kept to a hundredth of a second, so a drag does not leave 12.3456789 in the plan the agent renders. */
const TIME_STEPS_PER_S = 100;
export const snapTime = (t: number): number => Math.round(t * TIME_STEPS_PER_S) / TIME_STEPS_PER_S;

export type ClipEdge = "start" | "end";

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const clipAt = (edit: VideoEdit, index: number): Clip | undefined => (Number.isInteger(index) ? edit.clips[index] : undefined);

function reread(edit: VideoEdit, clips: Clip[]): VideoEdit {
  const read = readVideoEdit({ ...edit, clips });
  return read.ok ? read.edit : edit;
}

/** The clip's edge moved to `sourceTime` (snapped): held inside the video's time, never past the other end and never
 *  leaving the clip shorter than the minimum (a clip already shorter is only kept from shrinking further). */
function trimmed(clip: Clip, edge: ClipEdge, sourceTime: number): Clip {
  const time = snapTime(sourceTime);
  if (edge === "start") return { ...clip, start: clamp(time, 0, Math.max(clip.end - MIN_CLIP_LENGTH_S, clip.start)) };
  return { ...clip, end: clamp(time, Math.min(clip.start + MIN_CLIP_LENGTH_S, clip.end), MAX_TIME_S) };
}

/** One edge of the clip at `index` moved to a time in the source. */
export function trimClip(edit: VideoEdit, index: number, edge: ClipEdge, sourceTime: number): VideoEdit {
  const clip = clipAt(edit, index);
  if (!clip || !Number.isFinite(sourceTime)) return edit;
  return reread(
    edit,
    edit.clips.map((each, at) => (at === index ? trimmed(clip, edge, sourceTime) : each)),
  );
}

/** Where a split at an output time would cut: the clip there and the snapped source time, or null when it would
 *  leave a piece shorter than the minimum (at or near a boundary) or the edit already has as many clips as it can. */
function splitPoint(edit: VideoEdit, outputTime: number): { index: number; clip: Clip; sourceTime: number } | null {
  if (!Number.isFinite(outputTime) || edit.clips.length >= MAX_CLIPS) return null;
  const position = locate(edit.clips, outputTime);
  const clip = edit.clips[position.index];
  const sourceTime = snapTime(position.sourceTime);
  if (!clip || sourceTime - clip.start < MIN_CLIP_LENGTH_S || clip.end - sourceTime < MIN_CLIP_LENGTH_S) return null;
  return { index: position.index, clip, sourceTime };
}

export const canSplitAt = (edit: VideoEdit, outputTime: number): boolean => splitPoint(edit, outputTime) !== null;

/** The clip under an output time cut in two at that point in the source, both halves at its speed; where the
 *  first half is. Refused (the edit as it was, and null) where `canSplitAt` says no. */
export function splitAt(edit: VideoEdit, outputTime: number): { edit: VideoEdit; index: number | null } {
  const point = splitPoint(edit, outputTime);
  if (!point) return { edit, index: null };
  const { index, clip, sourceTime } = point;
  const halves = [
    { ...clip, end: sourceTime },
    { ...clip, start: sourceTime },
  ];
  return { edit: reread(edit, [...edit.clips.slice(0, index), ...halves, ...edit.clips.slice(index + 1)]), index };
}

/** The clip at `from` moved to play at place `to`, the others keeping their order. */
export function moveClip(edit: VideoEdit, from: number, to: number): VideoEdit {
  const clip = clipAt(edit, from);
  if (!clip || !Number.isInteger(to) || to < 0 || to >= edit.clips.length || to === from) return edit;
  const others = edit.clips.filter((_clip, at) => at !== from);
  return reread(edit, [...others.slice(0, to), clip, ...others.slice(to)]);
}

/** The clip at `index` removed; never the last one, since an edit with no clip plays nothing. */
export function deleteClip(edit: VideoEdit, index: number): VideoEdit {
  if (!clipAt(edit, index) || edit.clips.length <= 1) return edit;
  return reread(
    edit,
    edit.clips.filter((_clip, at) => at !== index),
  );
}
