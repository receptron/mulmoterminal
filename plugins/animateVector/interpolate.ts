import type { Drawing } from "../drawVector/drawing.js";
import type { VectorObject } from "../drawVector/objects.js";
import { readDrawing } from "../drawVector/drawing.js";
import { ANIMATED_PROPERTIES, type AnimatedProperty, type Animation, type Easing, type Keyframe, type Track } from "./animation.js";

// What an animation looks like at a moment: each animated property's value, and the drawing with those values in place.

const CUBIC = 3;
/** How far through a segment the motion is (0..1) at `progress` through its time, for the segment's easing. */
export function eased(easing: Easing, progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  switch (easing) {
    case "linear":
      return p;
    case "ease-in":
      return p ** CUBIC;
    case "ease-out":
      return 1 - (1 - p) ** CUBIC;
    case "ease-in-out":
      return p < 0.5 ? 4 * p ** CUBIC : 1 - (-2 * p + 2) ** CUBIC / 2;
    case "hold":
      return 0;
  }
}

/** The property's value at `t`, from the keyframes that set it: held before the first and after the last, eased
 *  between by the earlier keyframe's easing. Undefined when no keyframe sets it. */
export function valueAt(keyframes: readonly Keyframe[], property: AnimatedProperty, t: number): number | undefined {
  const setting = keyframes.filter((keyframe) => keyframe[property] !== undefined);
  const next = setting.findIndex((keyframe) => keyframe.t > t);
  if (next === 0) return setting[0]?.[property];
  const from = setting[(next === -1 ? setting.length : next) - 1];
  const to = next === -1 ? undefined : setting[next];
  const start = from?.[property];
  const end = to?.[property];
  if (!from || start === undefined) return undefined;
  if (!to || end === undefined) return start;
  return start + (end - start) * eased(from.easing, (t - from.t) / (to.t - from.t));
}

/** The animated values of a track at `t`: only the properties some keyframe sets. */
export const trackValuesAt = (track: Track, t: number): Partial<Record<AnimatedProperty, number>> =>
  Object.fromEntries(
    ANIMATED_PROPERTIES.flatMap((property) => {
      const value = valueAt(track.keyframes, property, t);
      return value === undefined ? [] : [[property, value]];
    }),
  );

function withValues(objects: readonly VectorObject[], byName: ReadonlyMap<string, Partial<Record<AnimatedProperty, number>>>): unknown[] {
  return objects.map((object) => {
    const values = byName.get(object.name) ?? {};
    const moved = { ...object, ...values };
    return object.kind === "group" ? { ...moved, children: withValues(object.children, byName) } : moved;
  });
}

/** The drawing as it is at `t` seconds: every animated object given its values then, read like any drawing. */
export function frameAt(animation: Animation, t: number): Drawing {
  const byName = new Map(animation.tracks.map((track) => [track.name, trackValuesAt(track, t)]));
  const { title, width, height, background, objects } = animation;
  return readDrawing({ ...(title === undefined ? {} : { title }), width, height, background, objects: withValues(objects, byName) }).drawing;
}
