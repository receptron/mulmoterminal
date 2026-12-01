import { describe, it, expect } from "vitest";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";
import { ANIMATED_PROPERTIES, EASINGS, isAnimation, MAX_DURATION_S, MAX_KEYFRAMES, readAnimation } from "../../../plugins/animateVector/animation";

const SAMPLES = 300;
const objects = [
  { kind: "rect", name: "box" },
  { kind: "group", name: "badge", children: [{ kind: "ellipse", name: "dot" }] },
];

function anyValue(random: SeededRandom, sensible: unknown): unknown {
  return random.pick([sensible, undefined, null, "x", -1e7, 1e7, Number.NaN, 0.5, 3, true, [], {}]);
}

function generatedArguments(seed: number): unknown {
  const random = seededRandom(seed);
  return {
    title: anyValue(random, "Logo"),
    duration: anyValue(random, 1 + random.below(10)),
    loop: anyValue(random, false),
    objects,
    tracks: Array.from({ length: random.below(4) }, () => ({
      name: random.pick(["box", "dot", "badge", "ghost", 3]),
      keyframes: Array.from({ length: random.below(6) }, () => ({
        t: anyValue(random, random.below(12)),
        easing: random.pick([...EASINGS, "bounce"]),
        ...Object.fromEntries(ANIMATED_PROPERTIES.filter(() => random.below(2) === 0).map((property) => [property, anyValue(random, random.below(400) - 200)])),
      })),
    })),
  };
}

describe("readAnimation", () => {
  it("gives a bare call a 3 s looping animation of nothing", () => {
    expect(readAnimation(undefined).animation).toEqual({ width: 512, height: 512, background: null, objects: [], duration: 3, loop: true, tracks: [] });
  });

  it("orders keyframes in time, keeps one per time (the later), holds them inside the animation and clamps their values", () => {
    const { animation } = readAnimation({
      duration: 2,
      objects,
      tracks: [
        {
          name: "box",
          keyframes: [{ t: 5, x: 10 }, { t: 0, x: 0, opacity: 400, easing: "ease-in" }, { t: 1, scaleX: 0 }, { t: 1, scaleX: 3 }, { t: 0.5 }],
        },
      ],
    });
    expect(animation.tracks[0]?.keyframes).toEqual([
      { t: 0, easing: "ease-in", x: 0, opacity: 100 },
      { t: 1, easing: "linear", scaleX: 3 },
      { t: 2, easing: "linear", x: 10 },
    ]);
  });

  it("says which tracks it could not use: an object that is not there, or no keyframe that sets anything", () => {
    const { animation, problems } = readAnimation({
      objects,
      tracks: [
        { name: "ghost", keyframes: [{ t: 0, x: 1 }] },
        { name: "box", keyframes: [{ t: 0 }] },
        { name: "dot", keyframes: [{ t: 0, y: 4 }] },
      ],
    });
    expect(animation.tracks.map((track) => track.name)).toEqual(["dot"]);
    expect(problems).toEqual(['track 1 dropped: no object named "ghost"', "track 2 (box) dropped: no usable keyframes"]);
  });

  it("keeps one track per object, the first, and says so of a repeat", () => {
    const { animation, problems } = readAnimation({
      objects,
      tracks: [
        { name: "box", keyframes: [{ t: 0, x: 1 }] },
        { name: "box", keyframes: [{ t: 0, x: 2 }] },
      ],
    });
    expect(animation.tracks).toEqual([{ name: "box", keyframes: [{ t: 0, easing: "linear", x: 1 }] }]);
    expect(problems).toEqual(["track 2 (box) dropped: box already has a track; one track per object"]);
  });

  it("keeps a turn past a full circle, and at most the keyframe limit, and clamps the duration", () => {
    const { animation, problems } = readAnimation({
      duration: 999,
      objects,
      tracks: [{ name: "box", keyframes: Array.from({ length: MAX_KEYFRAMES + 5 }, (_unused, index) => ({ t: index, rotation: index * 90 })) }],
    });
    expect(animation.duration).toBe(MAX_DURATION_S);
    expect(animation.tracks[0]?.keyframes).toHaveLength(MAX_KEYFRAMES);
    expect(problems).toEqual([`track 1 (box): only the first ${MAX_KEYFRAMES} keyframes in time are kept`]);
    expect(animation.tracks[0]?.keyframes[4]?.rotation).toBe(360);
  });

  it("is settled by one pass, and the stored-card guard accepts what it writes", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => generatedArguments(seed)).forEach((args) => {
      const { animation } = readAnimation(args);
      expect(readAnimation(animation)).toEqual({ animation, problems: [] });
      expect(isAnimation(animation)).toBe(true);
    });
  });

  it("refuses a stored animation that is not as it would be written", () => {
    const { animation } = readAnimation({ objects, tracks: [{ name: "box", keyframes: [{ t: 0, x: 1 }] }] });
    expect(isAnimation({ ...animation, duration: 0 })).toBe(false);
    expect(isAnimation({ ...animation, tracks: [{ name: "ghost", keyframes: [{ t: 0, easing: "linear", x: 1 }] }] })).toBe(false);
    expect(isAnimation("moving")).toBe(false);
  });
});
