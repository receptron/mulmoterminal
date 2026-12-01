import { formatNumber, markupAttributes, objectElement, placementAttributes, svgDocument } from "../drawVector/svg.js";
import type { VectorObject } from "../drawVector/objects.js";
import type { Animation, Track } from "./animation.js";
import { trackValuesAt } from "./interpolate.js";

// The animation as one SVG file that plays by itself (SMIL). Each animated object is drawn untransformed inside a
// `<g>` whose transform and opacity animate; the values are sampled from the same interpolation the card plays, at
// several points per segment, so the easing survives SMIL's straight steps between them.

const PERCENT = 100;
/** Samples between two keyframes: enough that an eased curve reads as a curve. */
export const SAMPLES_PER_SEGMENT = 12;
// Key times are written to six places and two that print the same are one, so what is written always rises.
const KEY_TIME_PLACES = 1_000_000;
/** A moment the track is sampled at: `t` is its key time, `at` the moment its values are read. They differ only for
 *  the held side of a jump (`before`), read inside the hold, since the hold may be shorter than any fixed offset. */
export interface SampleTime {
  t: number;
  at: number;
  before: boolean;
}

/** A key time as written: a share of the animation, to six places. */
export const keyTime = (t: number, duration: number): string => String(Math.round((t / duration) * KEY_TIME_PLACES) / KEY_TIME_PLACES);

/** The moments the track is sampled at: the start, the end, every keyframe and points between them. A hold ends with
 *  two samples at the same moment, the held value then the next one: equal key times in a row are a jump in SMIL,
 *  so the step is exact. */
export function sampleTimes(track: Track, duration: number): SampleTime[] {
  const between = track.keyframes.slice(1).flatMap((to, index): SampleTime[] => {
    const from = track.keyframes[index];
    if (!from) return [];
    if (from.easing === "hold") return [{ t: to.t, at: (from.t + to.t) / 2, before: true }];
    return Array.from({ length: SAMPLES_PER_SEGMENT - 1 }, (_unused, step) => {
      const t = from.t + ((to.t - from.t) * (step + 1)) / SAMPLES_PER_SEGMENT;
      return { t, at: t, before: false };
    });
  });
  // Later entries win a clash, so a keyframe's own time beats a point between keyframes that prints the same.
  const plain = (t: number): SampleTime => ({ t, at: t, before: false });
  const all: SampleTime[] = [...between, plain(0), plain(duration), ...track.keyframes.map((keyframe) => plain(keyframe.t))];
  const byKey = new Map(all.map((sample) => [`${keyTime(sample.t, duration)}|${sample.before}`, sample]));
  return [...byKey.values()].sort((a, b) => a.t - b.t || Number(b.before) - Number(a.before));
}

type Sample = { x: number; y: number; rotation: number; scaleX: number; scaleY: number; opacity: number };

function samplesOf(object: VectorObject, track: Track, times: readonly SampleTime[]): Sample[] {
  const still: Sample = { x: object.x, y: object.y, rotation: object.rotation, scaleX: object.scaleX, scaleY: object.scaleY, opacity: object.opacity };
  return times.map(({ at }) => ({ ...still, ...trackValuesAt(track, at) }));
}

function animations(samples: readonly Sample[], keyTimes: string, timing: Record<string, string>): string {
  const list = (pick: (sample: Sample) => string) => samples.map(pick).join(";");
  const transform = (type: string, values: string, additive: string) =>
    `<animateTransform${markupAttributes({ attributeName: "transform", type, values, keyTimes, additive, ...timing })}/>`;
  return [
    transform(
      "translate",
      list((s) => `${formatNumber(s.x)} ${formatNumber(s.y)}`),
      "replace",
    ),
    transform(
      "rotate",
      list((s) => formatNumber(s.rotation)),
      "sum",
    ),
    transform(
      "scale",
      list((s) => `${formatNumber(s.scaleX)} ${formatNumber(s.scaleY)}`),
      "sum",
    ),
    `<animate${markupAttributes({ attributeName: "opacity", values: list((s) => formatNumber(s.opacity / PERCENT)), keyTimes, ...timing })}/>`,
  ].join("");
}

const UNMOVED = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: PERCENT };

function element(object: VectorObject, tracks: ReadonlyMap<string, Track>, animation: Animation): string {
  if (!object.visible) return "";
  const track = tracks.get(object.name);
  const drawn = track ? { ...object, ...UNMOVED } : object;
  const inner =
    drawn.kind === "group"
      ? `<g${placementAttributes(drawn)}>${drawn.children.map((child) => element(child, tracks, animation)).join("")}</g>`
      : objectElement(drawn);
  if (!track) return inner;
  const times = sampleTimes(track, animation.duration);
  const samples = samplesOf(object, track, times);
  const keyTimes = times.map(({ t }) => keyTime(t, animation.duration)).join(";");
  const timing = { dur: `${formatNumber(animation.duration)}s`, repeatCount: animation.loop ? "indefinite" : "1", fill: "freeze" };
  // The <g> also carries the first frame as a plain transform, for a viewer that does not play SMIL.
  const first = samples[0];
  const still = first ? placementAttributes({ ...object, ...first }) : "";
  return `<g${still}>${animations(samples, keyTimes, timing)}${inner}</g>`;
}

/** The whole animation as a standalone SVG file that plays in a browser. */
export function toAnimatedSvg(animation: Animation): string {
  const tracks = new Map(animation.tracks.map((track) => [track.name, track]));
  return svgDocument(animation, animation.objects.map((object) => element(object, tracks, animation)).join(""));
}
