import { isRecord } from "../../common/isRecord.js";
import { checkVideoPath } from "./videoPath.js";

// A video edit: one source video, the parts of it kept (in play order, each at its own speed), and
// text shown over the result at times on the edited timeline.

/** An auto-cut of an hour-long talk keeps several hundred parts. */
export const MAX_CLIPS = 2000;
export const MAX_TEXTS = 200;
export const MAX_TEXT_LENGTH = 500;
/** A day: longer than any video this card is for, and a bound on what a stray number can ask for. */
export const MAX_TIME_S = 86_400;
export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;
export const DEFAULT_SPEED = 1;
export const TEXT_POSITIONS = ["top", "middle", "bottom"] as const;
export type TextPosition = (typeof TEXT_POSITIONS)[number];
export const DEFAULT_POSITION: TextPosition = "bottom";

export interface Clip {
  /** Seconds in the source. */
  start: number;
  /** Seconds in the source, after `start`. */
  end: number;
  speed: number;
}

export interface TimedText {
  text: string;
  /** Seconds on the edited timeline. */
  start: number;
  end: number;
  position: TextPosition;
}

export interface VideoEdit {
  videoPath: string;
  /** In play order; they may overlap in the source. */
  clips: Clip[];
  texts: TimedText[];
}

/** A usable edit and what had to be left out of it, or why there is nothing to show. */
export type VideoEditRead = { ok: true; edit: VideoEdit; problems: string[] } | { ok: false; message: string };

type ItemRead<T> = { ok: true; item: T; problems?: string[] } | { ok: false; problem: string };

const finite = (raw: unknown): raw is number => typeof raw === "number" && Number.isFinite(raw);
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value)) + 0;
const clampTime = (value: number): number => clamp(value, 0, MAX_TIME_S);

/** Start and end in range, end after start; the reason when they are not. */
function readSpan(raw: Record<string, unknown>): { ok: true; start: number; end: number } | { ok: false; problem: string } {
  if (!finite(raw.start) || !finite(raw.end)) return { ok: false, problem: "start and end must be numbers of seconds" };
  const start = clampTime(raw.start);
  const end = clampTime(raw.end);
  if (end <= start) return { ok: false, problem: `it ends at ${end} s, not after its start at ${start} s` };
  return { ok: true, start, end };
}

function readClip(raw: unknown): ItemRead<Clip> {
  if (!isRecord(raw)) return { ok: false, problem: "not an object" };
  const span = readSpan(raw);
  if (!span.ok) return span;
  const speed = finite(raw.speed) ? clamp(raw.speed, MIN_SPEED, MAX_SPEED) : DEFAULT_SPEED;
  return { ok: true, item: { start: span.start, end: span.end, speed } };
}

/** Trimmed words cut to the stored length. Trimmed again after the cut: a cut ending on a space would leave text that
 *  reads back shorter, and so not as stored. */
export const cutWords = (words: string): string => words.slice(0, MAX_TEXT_LENGTH).trimEnd();

function readText(raw: unknown): ItemRead<TimedText> {
  if (!isRecord(raw)) return { ok: false, problem: "not an object" };
  const words = typeof raw.text === "string" ? raw.text.trim() : "";
  if (words === "") return { ok: false, problem: "it has no text" };
  const span = readSpan(raw);
  if (!span.ok) return span;
  const position = TEXT_POSITIONS.find((candidate) => candidate === raw.position) ?? DEFAULT_POSITION;
  const text = cutWords(words);
  const problems = text === words ? [] : [`cut to ${MAX_TEXT_LENGTH} characters`];
  return { ok: true, item: { text, start: span.start, end: span.end, position }, problems };
}

/** A list read item by item: the first `max` kept, each unusable one named by its place in the call. */
function readList<T>(raw: unknown, max: number, label: string, readItem: (item: unknown) => ItemRead<T>): { items: T[]; problems: string[] } {
  const listed = Array.isArray(raw) ? raw : [];
  const over = listed.length > max ? [`only the first ${max} ${label}s are kept`] : [];
  const reads = listed.slice(0, max).map((item, index) => ({ read: readItem(item), place: `${label} ${index + 1}` }));
  const items = reads.flatMap(({ read }) => (read.ok ? [read.item] : []));
  const problems = reads.flatMap(({ read, place }) =>
    read.ok ? (read.problems ?? []).map((problem) => `${place} ${problem}`) : [`${place} dropped: ${read.problem}`],
  );
  return { items, problems: [...over, ...problems] };
}

/** Stands for the whole video until the card has read its length: the server cannot, and a clip needs an end. */
export const WHOLE_VIDEO_CLIP: Clip = { start: 0, end: MAX_TIME_S, speed: DEFAULT_SPEED };

/** No `clips` at all asks for the whole video; an empty or unusable list is still a mistake to report. */
export const asksForWholeVideo = (raw: unknown): boolean => isRecord(raw) && raw.clips === undefined;

/** The edit with its one clip running the length the player read, or null for a length that is no length. */
export function withWholeVideo(edit: VideoEdit, duration_s: number): VideoEdit | null {
  if (!finite(duration_s) || duration_s <= 0) return null;
  return { ...edit, clips: [{ start: 0, end: clampTime(duration_s), speed: DEFAULT_SPEED }] };
}

const isStandIn = (clips: readonly Clip[]): boolean =>
  clips.length === 1 && clips[0]?.start === WHOLE_VIDEO_CLIP.start && clips[0].end === WHOLE_VIDEO_CLIP.end && clips[0].speed === WHOLE_VIDEO_CLIP.speed;

/** The edit with its stand-in clip given the length, or null when there is nothing to settle: its clips are already
 *  real (measured before, or the user's), or the length is no length. Texts and the rest are kept as they are. */
export const settledWholeVideo = (edit: VideoEdit, duration_s: number): VideoEdit | null => (isStandIn(edit.clips) ? withWholeVideo(edit, duration_s) : null);

/** Any input to a playable edit: clamped, filled in and pruned, or the reason there is nothing to play. */
export function readVideoEdit(raw: unknown): VideoEditRead {
  const source = isRecord(raw) ? raw : {};
  const path = checkVideoPath(source.videoPath);
  if (!path.ok) return { ok: false, message: path.message };
  const clips = asksForWholeVideo(source) ? { items: [WHOLE_VIDEO_CLIP], problems: [] } : readList(source.clips, MAX_CLIPS, "clip", readClip);
  if (clips.items.length === 0) {
    const why = clips.problems.length === 0 ? "" : ` (${clips.problems.join("; ")})`;
    return {
      ok: false,
      message: `No usable clip${why}. Give at least one {start, end} in seconds of the source, or leave clips out for the whole video.`,
    };
  }
  const texts = readList(source.texts, MAX_TEXTS, "text", readText);
  return { ok: true, edit: { videoPath: path.videoPath, clips: clips.items, texts: texts.items }, problems: [...clips.problems, ...texts.problems] };
}

/** A stored edit exactly as `readVideoEdit` writes it: nothing to clamp, fill or drop. */
export function isVideoEdit(value: unknown): value is VideoEdit {
  if (!isRecord(value)) return false;
  const read = readVideoEdit(value);
  return read.ok && read.problems.length === 0 && JSON.stringify(read.edit) === JSON.stringify(value);
}
