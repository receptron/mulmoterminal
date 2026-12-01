import { isRecord } from "../../common/isRecord.js";
import { allObjects, readDrawing, type Drawing } from "../drawVector/drawing.js";
import { FULL_OPACITY, MAX_COORDINATE, MAX_SCALE } from "../drawVector/objects.js";

// An animation: a drawVector drawing, a duration, and per object name the keyframes that move it.

export const ANIMATED_PROPERTIES = ["x", "y", "rotation", "scaleX", "scaleY", "opacity"] as const;
export type AnimatedProperty = (typeof ANIMATED_PROPERTIES)[number];
export const EASINGS = ["linear", "ease-in", "ease-out", "ease-in-out", "hold"] as const;
export type Easing = (typeof EASINGS)[number];

export const MIN_DURATION_S = 0.1;
export const MAX_DURATION_S = 60;
export const DEFAULT_DURATION_S = 3;
export const MAX_KEYFRAMES = 50;
/** How far an animated turn may go either way, in degrees: a hundred full turns. */
export const MAX_TURN_DEGREES = 36_000;
const MIN_SCALE = 0.01;

export type Keyframe = { t: number; easing: Easing } & Partial<Record<AnimatedProperty, number>>;

export interface Track {
  /** The name of the object it moves, anywhere in the drawing's tree. */
  name: string;
  /** In time order, each at a different time. */
  keyframes: Keyframe[];
}

/** Flat, as the tool's arguments are: the drawing's own fields beside the animation's, so its title is where a card's
 *  identity reads it and an agent can animate a drawing it made by adding three fields. */
export interface Animation extends Drawing {
  /** Seconds. */
  duration: number;
  loop: boolean;
  tracks: Track[];
}

export interface AnimationRead {
  animation: Animation;
  /** What was dropped, said to the agent so it can fix the call. */
  problems: string[];
}

const RANGES: Record<AnimatedProperty, [number, number]> = {
  x: [-MAX_COORDINATE, MAX_COORDINATE],
  y: [-MAX_COORDINATE, MAX_COORDINATE],
  rotation: [-MAX_TURN_DEGREES, MAX_TURN_DEGREES],
  scaleX: [MIN_SCALE, MAX_SCALE],
  scaleY: [MIN_SCALE, MAX_SCALE],
  opacity: [0, FULL_OPACITY],
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value)) + 0;
const finite = (raw: unknown): raw is number => typeof raw === "number" && Number.isFinite(raw);

const readDuration = (raw: unknown): number => (finite(raw) ? clamp(raw, MIN_DURATION_S, MAX_DURATION_S) : DEFAULT_DURATION_S);

/** One keyframe, its time held inside the animation and its values in their ranges; null when it sets nothing. */
function readKeyframe(raw: unknown, duration: number): Keyframe | null {
  if (!isRecord(raw) || !finite(raw.t)) return null;
  const values = Object.fromEntries(
    ANIMATED_PROPERTIES.flatMap((property) => {
      const value = raw[property];
      return finite(value) ? [[property, clamp(value, ...RANGES[property])]] : [];
    }),
  );
  if (Object.keys(values).length === 0) return null;
  return { t: clamp(raw.t, 0, duration), easing: EASINGS.find((easing) => easing === raw.easing) ?? "linear", ...values };
}

/** The keyframes in time order; two at the same time are one, the later in the list winning. */
function readKeyframes(raw: unknown, duration: number): Keyframe[] {
  const read = (Array.isArray(raw) ? raw : []).flatMap((item) => readKeyframe(item, duration) ?? []);
  const byTime = new Map(read.map((keyframe) => [keyframe.t, keyframe]));
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

function readTracks(raw: unknown, drawing: Drawing, duration: number): { tracks: Track[]; problems: string[] } {
  const names = new Set(allObjects(drawing.objects).map((object) => object.name));
  const listed = Array.isArray(raw) ? raw : [];
  const problems: string[] = [];
  const byName = new Map<string, Track>();
  listed.forEach((item, index) => {
    const name = isRecord(item) && typeof item.name === "string" ? item.name.trim() : "";
    const keyframes = isRecord(item) ? readKeyframes(item.keyframes, duration) : [];
    if (!names.has(name)) problems.push(`track ${index + 1} dropped: no object named ${JSON.stringify(name)}`);
    else if (byName.has(name)) problems.push(`track ${index + 1} (${name}) dropped: ${name} already has a track; one track per object`);
    else if (keyframes.length === 0) problems.push(`track ${index + 1} (${name}) dropped: no usable keyframes`);
    else {
      if (keyframes.length > MAX_KEYFRAMES) problems.push(`track ${index + 1} (${name}): only the first ${MAX_KEYFRAMES} keyframes in time are kept`);
      byName.set(name, { name, keyframes: keyframes.slice(0, MAX_KEYFRAMES) });
    }
  });
  return { tracks: [...byName.values()], problems };
}

/** Any input to a playable animation, and what had to be left out of it. */
export function readAnimation(raw: unknown): AnimationRead {
  const source = isRecord(raw) ? raw : {};
  const { drawing, problems: drawingProblems } = readDrawing(source);
  const duration = readDuration(source.duration);
  const { tracks, problems } = readTracks(source.tracks, drawing, duration);
  return { animation: { ...drawing, duration, loop: source.loop !== false, tracks }, problems: [...drawingProblems, ...problems] };
}

/** A stored animation exactly as `readAnimation` writes it: nothing to clamp, drop or reorder. */
export function isAnimation(value: unknown): value is Animation {
  if (!isRecord(value)) return false;
  const read = readAnimation(value);
  return read.problems.length === 0 && JSON.stringify(read.animation) === JSON.stringify(value);
}
