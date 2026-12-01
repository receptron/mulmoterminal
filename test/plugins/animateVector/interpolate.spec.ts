import { describe, it, expect } from "vitest";
import { readAnimation, type Keyframe } from "../../../plugins/animateVector/animation";
import { eased, frameAt, valueAt } from "../../../plugins/animateVector/interpolate";
import { EASINGS } from "../../../plugins/animateVector/animation";

const CLOSE = 9;
const keyframes: Keyframe[] = [
  { t: 1, easing: "linear", x: 0 },
  { t: 2, easing: "hold", x: 100, y: 5 },
  { t: 3, easing: "linear", x: 50 },
];

describe("eased", () => {
  it("starts at 0 and ends at 1 for every easing but hold, which stays at 0", () => {
    EASINGS.filter((easing) => easing !== "hold").forEach((easing) => {
      expect(eased(easing, 0)).toBeCloseTo(0, CLOSE);
      expect(eased(easing, 1)).toBeCloseTo(1, CLOSE);
    });
    expect(eased("hold", 0.99)).toBe(0);
  });

  it("is slow at the start for ease-in, at the end for ease-out, and halfway at the middle for ease-in-out", () => {
    expect(eased("ease-in", 0.5)).toBeLessThan(0.5);
    expect(eased("ease-out", 0.5)).toBeGreaterThan(0.5);
    expect(eased("ease-in-out", 0.5)).toBeCloseTo(0.5, CLOSE);
    expect(eased("linear", 2)).toBe(1);
  });
});

describe("valueAt", () => {
  it("holds the first value before it and the last after it", () => {
    expect(valueAt(keyframes, "x", 0)).toBe(0);
    expect(valueAt(keyframes, "x", 9)).toBe(50);
  });

  it("moves between keyframes with the earlier one's easing, and a hold waits for the next keyframe", () => {
    expect(valueAt(keyframes, "x", 1.5)).toBeCloseTo(50, CLOSE);
    expect(valueAt(keyframes, "x", 2.9)).toBe(100);
    expect(valueAt(keyframes, "x", 3)).toBe(50);
  });

  it("uses only the keyframes that set the property, and gives nothing for one none sets", () => {
    expect(valueAt(keyframes, "y", 0)).toBe(5);
    expect(valueAt(keyframes, "y", 3)).toBe(5);
    expect(valueAt(keyframes, "opacity", 1)).toBeUndefined();
    expect(valueAt([], "x", 1)).toBeUndefined();
  });
});

describe("frameAt", () => {
  it("is the drawing with every animated object, nested ones too, given its values at that moment", () => {
    const { animation } = readAnimation({
      duration: 2,
      objects: [
        { kind: "rect", name: "box", x: 7 },
        { kind: "group", name: "badge", children: [{ kind: "ellipse", name: "dot", opacity: 80 }] },
      ],
      tracks: [
        {
          name: "box",
          keyframes: [
            { t: 0, y: 0 },
            { t: 2, y: 100 },
          ],
        },
        {
          name: "dot",
          keyframes: [
            { t: 0, opacity: 0, rotation: 0 },
            { t: 2, opacity: 100, rotation: 270 },
          ],
        },
      ],
    });
    const middle = frameAt(animation, 1);
    expect(middle.objects[0]).toMatchObject({ x: 7, y: 50 });
    const badge = middle.objects[1];
    expect(badge?.kind === "group" && badge.children[0]).toMatchObject({ opacity: 50, rotation: 135 });
    // A turn past half a circle is drawn as the same turn the other way.
    const end = frameAt(animation, 2).objects[1];
    expect(end?.kind === "group" && end.children[0]?.rotation).toBe(-90);
  });
});
