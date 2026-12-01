import { describe, it, expect } from "vitest";
import { MAX_KEYFRAMES, readAnimation } from "../../../plugins/animateVector/animation";
import { addKeyframe, canAddKeyframe, moveKeyframe, removeKeyframe, setEasing, snapTime } from "../../../plugins/animateVector/keyframeEditing";
import { frameAt } from "../../../plugins/animateVector/interpolate";

const animation = readAnimation({
  duration: 4,
  objects: [
    { kind: "rect", name: "box", x: 5, opacity: 80 },
    { kind: "ellipse", name: "dot" },
  ],
  tracks: [
    {
      name: "box",
      keyframes: [
        { t: 0, x: 0 },
        { t: 2, x: 100, easing: "ease-in" },
        { t: 4, x: 200 },
      ],
    },
  ],
}).animation;
const times = (a: typeof animation, name = "box") => a.tracks.find((track) => track.name === name)?.keyframes.map((keyframe) => keyframe.t);

describe("moveKeyframe", () => {
  it("moves a keyframe in time keeping its values, snapped and held inside, and says where it landed", () => {
    const moved = moveKeyframe(animation, { name: "box", index: 1 }, 3.33333);
    expect(times(moved.animation)).toEqual([0, 3.33, 4]);
    expect(moved.ref).toEqual({ name: "box", index: 1 });
    expect(moved.animation.tracks[0]?.keyframes[1]).toMatchObject({ x: 100, easing: "ease-in" });
    const past = moveKeyframe(animation, { name: "box", index: 0 }, 9);
    expect(times(past.animation)).toEqual([2, 4]);
    expect(past.ref).toEqual({ name: "box", index: 1 });
    expect(past.animation.tracks[0]?.keyframes[1]).toMatchObject({ x: 0 });
  });

  it("leaves the animation alone for a keyframe that is not there", () => {
    expect(moveKeyframe(animation, { name: "box", index: 9 }, 1).animation).toBe(animation);
    expect(moveKeyframe(animation, { name: "dot", index: 0 }, 1).animation).toBe(animation);
  });
});

describe("addKeyframe", () => {
  it("adds a keyframe holding the values then, so the motion does not change", () => {
    const added = addKeyframe(animation, "box", 1);
    expect(times(added.animation)).toEqual([0, 1, 2, 4]);
    expect(added.ref).toEqual({ name: "box", index: 1 });
    [0.5, 1, 1.5].forEach((t) => expect(frameAt(added.animation, t).objects[0]?.x).toBeCloseTo(frameAt(animation, t).objects[0]?.x ?? 0, 9));
  });

  it("changes nothing where a keyframe already is, returning that one, and takes no more into a full track", () => {
    expect(addKeyframe(animation, "box", 2)).toEqual({ animation, ref: { name: "box", index: 1 } });
    const full = readAnimation({
      duration: 60,
      objects: [{ kind: "rect", name: "box" }],
      tracks: [{ name: "box", keyframes: Array.from({ length: MAX_KEYFRAMES }, (_unused, index) => ({ t: index, x: index })) }],
    }).animation;
    expect(addKeyframe(full, "box", 0.5)).toEqual({ animation: full, ref: null });
    expect(canAddKeyframe(full, "box", 0.5)).toBe(false);
    expect(canAddKeyframe(full, "box", 3)).toBe(true);
    expect(canAddKeyframe(animation, "box", 1)).toBe(true);
  });

  it("starts a track for an object with none from its own placement, and does nothing for an unknown name", () => {
    const started = addKeyframe(animation, "dot", 0.5);
    expect(started.animation.tracks.map((track) => track.name)).toEqual(["box", "dot"]);
    expect(started.animation.tracks[1]?.keyframes[0]).toMatchObject({ t: 0.5, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 100 });
    expect(addKeyframe(animation, "ghost", 1)).toEqual({ animation, ref: null });
  });
});

describe("removeKeyframe and setEasing", () => {
  it("removes a keyframe, and the track with its last one, keeping the other tracks in their order", () => {
    expect(times(removeKeyframe(animation, { name: "box", index: 1 }))).toEqual([0, 4]);
    const two = addKeyframe(animation, "dot", 1).animation;
    const emptied = removeKeyframe(two, { name: "box", index: 0 });
    expect(emptied.tracks.map((track) => track.name)).toEqual(["box", "dot"]);
    const single = readAnimation({ objects: [{ kind: "rect", name: "box" }], tracks: [{ name: "box", keyframes: [{ t: 0, x: 1 }] }] }).animation;
    expect(removeKeyframe(single, { name: "box", index: 0 }).tracks).toEqual([]);
  });

  it("changes one keyframe's easing", () => {
    expect(setEasing(animation, { name: "box", index: 0 }, "hold").tracks[0]?.keyframes.map((keyframe) => keyframe.easing)).toEqual([
      "hold",
      "ease-in",
      "linear",
    ]);
    expect(setEasing(animation, { name: "box", index: 7 }, "hold")).toBe(animation);
  });
});

describe("snapTime", () => {
  it("keeps a time to a hundredth of a second", () => {
    expect(snapTime(1.23456)).toBeCloseTo(1.23, 9);
    expect(snapTime(0.016)).toBeCloseTo(0.02, 9);
  });
});
