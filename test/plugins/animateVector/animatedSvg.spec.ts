import { describe, it, expect } from "vitest";
import { readAnimation } from "../../../plugins/animateVector/animation";
import { keyTime, sampleTimes, SAMPLES_PER_SEGMENT, toAnimatedSvg } from "../../../plugins/animateVector/animatedSvg";
import { toSvg } from "../../../plugins/drawVector/svg";

const animated = (tracks: unknown[], extra: Record<string, unknown> = {}) =>
  readAnimation({
    width: 100,
    height: 100,
    duration: 2,
    objects: [
      { kind: "rect", name: "box", width: 10, height: 10, x: 5, y: 5 },
      { kind: "ellipse", name: "still" },
    ],
    tracks,
    ...extra,
  }).animation;

describe("sampleTimes", () => {
  it("rises from the start to the end through every keyframe, with points between them", () => {
    const [track] = animated([
      {
        name: "box",
        keyframes: [
          { t: 0.5, x: 0 },
          { t: 1.5, x: 10 },
        ],
      },
    ]).tracks;
    if (!track) throw new Error("no track");
    const times = sampleTimes(track, 2).map((sample) => sample.t);
    expect(times[0]).toBe(0);
    expect(times.at(-1)).toBe(2);
    expect(times).toContain(0.5);
    expect(times).toContain(1.5);
    expect(times).toHaveLength(2 + 2 + SAMPLES_PER_SEGMENT - 1);
    times.slice(1).forEach((t, index) => expect(t).toBeGreaterThan(times[index] ?? Number.POSITIVE_INFINITY));
  });

  it("ends a hold with two samples at the next keyframe's moment, the held value first, so the step is exact", () => {
    const [track] = animated([
      {
        name: "box",
        keyframes: [
          { t: 0, x: 0, easing: "hold" },
          { t: 1, x: 10 },
        ],
      },
    ]).tracks;
    if (!track) throw new Error("no track");
    expect(sampleTimes(track, 2)).toEqual([
      { t: 0, at: 0, before: false },
      { t: 1, at: 0.5, before: true },
      { t: 1, at: 1, before: false },
      { t: 2, at: 2, before: false },
    ]);
    const svg = toAnimatedSvg(
      animated([
        {
          name: "box",
          keyframes: [
            { t: 0, x: 0, easing: "hold" },
            { t: 1, x: 10 },
          ],
        },
      ]),
    );
    expect(svg).toContain('values="0 5;0 5;10 5;10 5" keyTimes="0;0.5;0.5;1"');
  });

  it("reads a hold's value inside the hold however short it is", () => {
    const svg = toAnimatedSvg(
      animated([
        {
          name: "box",
          keyframes: [
            { t: 0, x: 0 },
            { t: 0.5000000001, x: 40, easing: "hold" },
            { t: 0.5000000002, x: 80 },
          ],
        },
      ]),
    );
    // The held 40 is written just before the jump to 80, not the value from before the hold began.
    expect(svg).toContain("40 5;80 5");
  });

  it("never writes two key times that print the same unless it means a jump, even close together in a long animation", () => {
    const long = animated(
      [
        {
          name: "box",
          keyframes: [
            { t: 0, x: 0 },
            { t: 0.01, x: 10 },
            { t: 0.011, x: 20 },
          ],
        },
      ],
      { duration: 60 },
    );
    const svg = toAnimatedSvg(long);
    const written = /keyTimes="([^"]*)"/.exec(svg)?.[1]?.split(";").map(Number) ?? [];
    expect(written.length).toBeGreaterThan(3);
    written.slice(1).forEach((value, index) => expect(value).toBeGreaterThan(written[index] ?? Number.POSITIVE_INFINITY));
    expect(written).toContain(Number(keyTime(0.01, 60)));
  });
});

describe("toAnimatedSvg", () => {
  it("is the plain drawing when nothing is animated", () => {
    const animation = animated([]);
    expect(toAnimatedSvg(animation)).toBe(toSvg(animation));
  });

  it("wraps an animated object in a group whose transform and opacity animate, and leaves the others as they are", () => {
    const svg = toAnimatedSvg(
      animated([
        {
          name: "box",
          keyframes: [
            { t: 0, x: 0, rotation: 0, opacity: 0 },
            { t: 2, x: 90, rotation: 360, opacity: 100 },
          ],
        },
      ]),
    );
    expect(svg).toContain('<g transform="translate(0 5)" opacity="0"><animateTransform attributeName="transform" type="translate"');
    expect(svg).toContain('type="rotate" values="0;');
    expect(svg).toContain(';360"');
    expect(svg).toContain('additive="sum"');
    expect(svg).toContain('<animate attributeName="opacity" values="0;');
    expect(svg).toContain('dur="2s" repeatCount="indefinite" fill="freeze"');
    // The object itself is drawn untransformed inside the group, so its own placement does not fight the animation.
    expect(svg).toContain('<rect x="-5" y="-5" width="10" height="10"');
    expect(svg).toContain('<ellipse rx="50" ry="50"');
  });

  it("holds a property before the first keyframe that sets it, and keeps the object's own value for one no keyframe sets", () => {
    const svg = toAnimatedSvg(
      animated([
        {
          name: "box",
          keyframes: [
            { t: 0, x: 0 },
            { t: 2, rotation: 90 },
          ],
        },
      ]),
    );
    expect(svg).toContain('type="rotate" values="90;');
    expect(svg).toContain('type="translate" values="0 5;');
  });

  it("plays once when it does not loop", () => {
    expect(
      toAnimatedSvg(
        animated(
          [
            {
              name: "box",
              keyframes: [
                { t: 0, x: 0 },
                { t: 1, x: 9 },
              ],
            },
          ],
          { loop: false },
        ),
      ),
    ).toContain('repeatCount="1"');
  });

  it("animates a group as one, its children inside it", () => {
    const { animation } = readAnimation({
      objects: [{ kind: "group", name: "badge", x: 10, children: [{ kind: "rect", name: "box" }] }],
      tracks: [
        {
          name: "badge",
          keyframes: [
            { t: 0, y: 0 },
            { t: 1, y: 20 },
          ],
        },
      ],
    });
    const svg = toAnimatedSvg(animation);
    // The badge's group is the animated wrapper; the badge itself is drawn inside it unmoved, its child within that.
    expect(
      svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><g transform="translate(10 0)"><animateTransform'),
    ).toBe(true);
    expect(svg).toContain('<animate attributeName="opacity" values="1;');
    expect(svg).toContain("/><g><rect ");
  });
});
