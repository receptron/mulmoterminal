import { allObjects } from "../drawVector/drawing.js";
import { MAX_KEYFRAMES, readAnimation, type AnimatedProperty, type Animation, type Easing, type Keyframe } from "./animation.js";
import { trackValuesAt } from "./interpolate.js";

// The card's edits to an animation's keyframes. Each result is read again through readAnimation, so the card never
// holds what the agent's call could not have produced: times inside the animation, one keyframe per time, in order.

/** Times are kept to a hundredth of a second, so a drag does not leave 1.2345678 in the document. */
const TIME_STEPS_PER_S = 100;
export const snapTime = (t: number): number => Math.round(t * TIME_STEPS_PER_S) / TIME_STEPS_PER_S;

/** Where a keyframe is: the object it moves and its place in that object's track. */
export interface KeyframeRef {
  name: string;
  index: number;
}

const reread = (animation: Animation, tracks: unknown[]): Animation => readAnimation({ ...animation, tracks }).animation;

/** The tracks with the object's keyframes replaced in place (a new track added at the end), or its track removed when
 *  there are none left. */
function withKeyframes(animation: Animation, name: string, keyframes: readonly Keyframe[]): unknown[] {
  const exists = animation.tracks.some((track) => track.name === name);
  const own = keyframes.length === 0 ? [] : [{ name, keyframes }];
  const replaced = animation.tracks.flatMap((track) => (track.name === name ? own : [track]));
  return exists || keyframes.length === 0 ? replaced : [...replaced, { name, keyframes }];
}

const keyframesOf = (animation: Animation, name: string): Keyframe[] => animation.tracks.find((track) => track.name === name)?.keyframes ?? [];

/** Where a keyframe at `t` ended up in its object's track, after the track was read again. */
const indexAt = (animation: Animation, name: string, t: number): number => keyframesOf(animation, name).findIndex((keyframe) => keyframe.t === t);

/** The keyframe moved to `t` (snapped, held inside the animation), keeping its values. On another keyframe's time it
 *  replaces that one. Where it landed is returned, since moving past a neighbour reorders the track. */
export function moveKeyframe(animation: Animation, ref: KeyframeRef, t: number): { animation: Animation; ref: KeyframeRef } {
  const keyframes = keyframesOf(animation, ref.name);
  const moving = keyframes[ref.index];
  if (!moving) return { animation, ref };
  const time = Math.min(animation.duration, Math.max(0, snapTime(t)));
  // Listed last, so where it lands on another keyframe's time it is the one kept.
  const others = keyframes.filter((_keyframe, at) => at !== ref.index);
  const next = reread(animation, withKeyframes(animation, ref.name, [...others, { ...moving, t: time }]));
  return { animation: next, ref: { name: ref.name, index: indexAt(next, ref.name, time) } };
}

/** The object's values at `t`: every property its track sets there, or, with no track yet, its own placement. */
function valuesAt(animation: Animation, name: string, t: number): Partial<Record<AnimatedProperty, number>> {
  const track = animation.tracks.find((each) => each.name === name);
  if (track) return trackValuesAt(track, t);
  const object = allObjects(animation.objects).find((each) => each.name === name);
  return object ? { x: object.x, y: object.y, rotation: object.rotation, scaleX: object.scaleX, scaleY: object.scaleY, opacity: object.opacity } : {};
}

/** Whether a keyframe can be added to the object at `t`: one already there is selected instead, and a full track
 *  takes no more. */
export function canAddKeyframe(animation: Animation, name: string, t: number): boolean {
  const keyframes = keyframesOf(animation, name);
  const time = Math.min(animation.duration, Math.max(0, snapTime(t)));
  return keyframes.some((keyframe) => keyframe.t === time) || keyframes.length < MAX_KEYFRAMES;
}

/** A keyframe at `t` holding the object's values then, so adding one leaves the motion as it was. Where a keyframe is
 *  already at that time, nothing changes and that one is returned; a full track takes no more (null). */
export function addKeyframe(animation: Animation, name: string, t: number): { animation: Animation; ref: KeyframeRef | null } {
  const time = Math.min(animation.duration, Math.max(0, snapTime(t)));
  const existing = indexAt(animation, name, time);
  if (existing !== -1) return { animation, ref: { name, index: existing } };
  const keyframes = keyframesOf(animation, name);
  const values = valuesAt(animation, name, time);
  if (Object.keys(values).length === 0 || keyframes.length >= MAX_KEYFRAMES) return { animation, ref: null };
  const next = reread(animation, withKeyframes(animation, name, [...keyframes, { t: time, easing: "linear" as const, ...values }]));
  return { animation: next, ref: { name, index: indexAt(next, name, time) } };
}

/** The keyframe removed; the track goes with its last keyframe. */
export function removeKeyframe(animation: Animation, ref: KeyframeRef): Animation {
  const keyframes = keyframesOf(animation, ref.name);
  if (!keyframes[ref.index]) return animation;
  return reread(
    animation,
    withKeyframes(
      animation,
      ref.name,
      keyframes.filter((_keyframe, at) => at !== ref.index),
    ),
  );
}

/** The keyframe's easing: how the object moves from it to the next keyframe. */
export function setEasing(animation: Animation, ref: KeyframeRef, easing: Easing): Animation {
  const keyframes = keyframesOf(animation, ref.name);
  if (!keyframes[ref.index]) return animation;
  return reread(
    animation,
    withKeyframes(
      animation,
      ref.name,
      keyframes.map((keyframe, at) => (at === ref.index ? { ...keyframe, easing } : keyframe)),
    ),
  );
}
