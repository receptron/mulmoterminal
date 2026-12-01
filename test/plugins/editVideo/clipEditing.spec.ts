import { describe, it, expect } from "vitest";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";
import { isVideoEdit, MAX_CLIPS, MAX_TIME_S, type Clip, type VideoEdit } from "../../../plugins/editVideo/edit";
import { canSplitAt, deleteClip, MIN_CLIP_LENGTH_S, moveClip, snapTime, splitAt, trimClip, type ClipEdge } from "../../../plugins/editVideo/clipEditing";
import { clipLength, clipOffsets, editLength } from "../../../plugins/editVideo/timeline";

const SAMPLES = 300;
const CLOSE_DIGITS = 9;
/** Half the hundredth a cut is snapped to, and room for floating-point error on top. */
const HALF_SNAP_S = 0.005;
const FLOAT_SLACK = 1e-9;

const clip = (start: number, end: number, speed = 1): Clip => ({ start, end, speed });
const TEXTS = [{ text: "Hi", start: 0, end: 30, position: "bottom" as const }];
const editOf = (clips: Clip[]): VideoEdit => ({ videoPath: "/v/talk.mp4", clips, texts: TEXTS });

// 10 s, then 2 s (4 s of source at double speed), then 2 s (1 s at half speed): 14 s in all.
const base = editOf([clip(10, 20), clip(0, 4, 2), clip(30, 31, 0.5)]);

describe("trimClip", () => {
  it("moves a clip's start or end to a time in the source, snapped to a hundredth", () => {
    expect(trimClip(base, 0, "start", 12.3456).clips[0]).toEqual(clip(12.35, 20));
    expect(trimClip(base, 0, "end", 25).clips[0]).toEqual(clip(10, 25));
    expect(trimClip(base, 1, "start", 1).clips[1]).toEqual(clip(1, 4, 2));
    expect(trimClip(base, 1, "end", 3).clips).toEqual([clip(10, 20), clip(0, 3, 2), clip(30, 31, 0.5)]);
  });

  it("never crosses the other end and never leaves the clip shorter than the minimum", () => {
    expect(trimClip(base, 0, "start", 50).clips[0]).toEqual(clip(20 - MIN_CLIP_LENGTH_S, 20));
    expect(trimClip(base, 0, "end", 0).clips[0]).toEqual(clip(10, 10 + MIN_CLIP_LENGTH_S));
    expect(trimClip(base, 0, "end", 10.05).clips[0]).toEqual(clip(10, 10 + MIN_CLIP_LENGTH_S));
  });

  it("holds an edge inside the video's time", () => {
    expect(trimClip(base, 0, "start", -5).clips[0]).toEqual(clip(0, 20));
    expect(trimClip(base, 0, "end", 1e9).clips[0]).toEqual(clip(10, MAX_TIME_S));
  });

  it("only keeps a clip the agent made shorter than the minimum from shrinking further", () => {
    const short = editOf([clip(5, 5.04)]);
    expect(trimClip(short, 0, "start", 5.03).clips[0]).toEqual(clip(5, 5.04));
    expect(trimClip(short, 0, "start", 4).clips[0]).toEqual(clip(4, 5.04));
    expect(trimClip(short, 0, "end", 5.01).clips[0]).toEqual(clip(5, 5.04));
    expect(trimClip(short, 0, "end", 6).clips[0]).toEqual(clip(5, 6));
  });

  it("changes nothing for an index or time that names nothing", () => {
    [-1, 3, 0.5, Number.NaN].forEach((index) => expect(trimClip(base, index, "start", 1)).toBe(base));
    [Number.NaN, Infinity, -Infinity].forEach((time) => expect(trimClip(base, 0, "end", time)).toBe(base));
  });
});

describe("splitAt", () => {
  it("cuts the clip under the play head in two at that point in the source, keeping its speed and the edit's length", () => {
    const { edit, index } = splitAt(base, 11);
    expect(index).toBe(1);
    expect(edit.clips).toEqual([clip(10, 20), clip(0, 2, 2), clip(2, 4, 2), clip(30, 31, 0.5)]);
    expect(editLength(edit.clips)).toBe(editLength(base.clips));
    expect(splitAt(base, 5).edit.clips.slice(0, 2)).toEqual([clip(10, 15), clip(15, 20)]);
  });

  it("refuses at a boundary, within the minimum of one, and past the edit's ends", () => {
    [0, 10, 10.01, 9.99, 12, 14, -3, 99, Number.NaN].forEach((time) => {
      expect(canSplitAt(base, time)).toBe(false);
      expect(splitAt(base, time)).toEqual({ edit: base, index: null });
    });
    expect(canSplitAt(base, 10 - MIN_CLIP_LENGTH_S)).toBe(true);
  });

  it("refuses once the edit has as many clips as it can hold", () => {
    const full = editOf(Array.from({ length: MAX_CLIPS }, (_unused, at) => clip(at, at + 1)));
    expect(canSplitAt(full, 0.5)).toBe(false);
    expect(splitAt(full, 0.5).edit).toBe(full);
  });
});

describe("moveClip", () => {
  it("moves a clip to a new place, the others keeping their order", () => {
    expect(moveClip(base, 0, 2).clips).toEqual([clip(0, 4, 2), clip(30, 31, 0.5), clip(10, 20)]);
    expect(moveClip(base, 2, 0).clips).toEqual([clip(30, 31, 0.5), clip(10, 20), clip(0, 4, 2)]);
    expect(moveClip(base, 1, 2).clips).toEqual([clip(10, 20), clip(30, 31, 0.5), clip(0, 4, 2)]);
  });

  it("changes nothing for a place that is not one, or the clip's own", () => {
    [
      [0, 0],
      [0, 3],
      [0, -1],
      [3, 0],
      [-1, 0],
      [0.5, 1],
      [0, 1.5],
      [Number.NaN, 0],
    ].forEach(([from, to]) => expect(moveClip(base, from ?? 0, to ?? 0)).toBe(base));
  });
});

describe("deleteClip", () => {
  it("removes a clip", () => {
    expect(deleteClip(base, 1).clips).toEqual([clip(10, 20), clip(30, 31, 0.5)]);
  });

  it("never removes the last clip, and changes nothing for an index that names nothing", () => {
    const single = editOf([clip(0, 1)]);
    expect(deleteClip(single, 0)).toBe(single);
    [-1, 3, 1.5, Number.NaN].forEach((index) => expect(deleteClip(base, index)).toBe(base));
  });
});

describe("snapTime", () => {
  it("keeps a time to a hundredth of a second", () => {
    expect(snapTime(1.23456)).toBeCloseTo(1.23, CLOSE_DIGITS);
    expect(snapTime(1.236)).toBeCloseTo(1.24, CLOSE_DIGITS);
    expect(snapTime(0)).toBe(0);
  });
});

/** Clips anywhere in a ten-minute source, overlapping and out of order, some shorter than a trim may leave them. */
function generatedEdit(random: SeededRandom): VideoEdit {
  const clips = Array.from({ length: 1 + random.below(6) }, () => {
    const start = random.below(60000) / 100;
    return clip(start, start + (1 + random.below(3000)) / 100, random.pick([0.25, 0.5, 1, 1.5, 2, 4]));
  });
  return editOf(clips);
}

const anyTime = (random: SeededRandom): number => random.pick([random.below(70000) / 100, -random.below(100), Number.NaN, Infinity, 1e9]);
const anyIndex = (random: SeededRandom, edit: VideoEdit): number => random.pick([random.below(edit.clips.length), -1, edit.clips.length, 0.5]);

/** One edit of any kind, with any index and time; what it should do to the edit's length is checked beside it. */
function generatedChange(random: SeededRandom, edit: VideoEdit): VideoEdit {
  const index = anyIndex(random, edit);
  const kind = random.below(4);
  if (kind === 0) return trimClip(edit, index, random.pick<ClipEdge>(["start", "end"]), anyTime(random));
  if (kind === 1) return splitAt(edit, random.pick([random.fraction() * editLength(edit.clips), anyTime(random)])).edit;
  if (kind === 2) return moveClip(edit, index, anyIndex(random, edit));
  return deleteClip(edit, index);
}

/** What every edit leaves: a stored-format edit with clips, each running forwards, as long as they are, the text as it was. */
function expectSound(next: VideoEdit, seed: number) {
  expect(isVideoEdit(next), `seed ${seed}`).toBe(true);
  expect(next.texts).toEqual(TEXTS);
  expect(next.clips.length).toBeGreaterThan(0);
  const sum = next.clips.reduce((total, each) => total + clipLength(each), 0);
  expect(editLength(next.clips)).toBeCloseTo(sum, CLOSE_DIGITS);
  expect(next.clips.every((each) => each.end > each.start)).toBe(true);
}

describe("every clip edit, over generated edits", () => {
  it("leaves an edit the stored-format guard accepts, as long as its clips, with the text untouched", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seed).forEach((seed) => {
      const random = seededRandom(seed);
      const steps = 1 + random.below(8);
      Array.from({ length: steps }).reduce<VideoEdit>((edit) => {
        const next = generatedChange(random, edit);
        expectSound(next, seed);
        return next;
      }, generatedEdit(random));
    });
  });

  it("keeps the edit's length through a split and a move, and takes exactly the deleted clip's length out", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seed).forEach((seed) => {
      const random = seededRandom(seed);
      const edit = generatedEdit(random);
      const length = editLength(edit.clips);
      const index = random.below(edit.clips.length);
      expect(editLength(splitAt(edit, random.fraction() * length).edit.clips)).toBeCloseTo(length, CLOSE_DIGITS);
      expect(editLength(moveClip(edit, index, random.below(edit.clips.length)).clips)).toBeCloseTo(length, CLOSE_DIGITS);
      const removed = edit.clips.length > 1 ? clipLength(edit.clips[index] ?? clip(0, 1)) : 0;
      expect(editLength(deleteClip(edit, index).clips)).toBeCloseTo(length - removed, CLOSE_DIGITS);
    });
  });

  it("splits where the play head is: the second half starts at the play head's output time", () => {
    Array.from({ length: SAMPLES }, (_unused, seed) => seed).forEach((seed) => {
      const random = seededRandom(seed);
      const edit = generatedEdit(random);
      const at = random.fraction() * editLength(edit.clips);
      const { edit: next, index } = splitAt(edit, at);
      if (index === null) return;
      const offset = clipOffsets(next.clips)[index + 1] ?? 0;
      const speed = next.clips[index]?.speed ?? 1;
      // The cut is snapped to a hundredth of the source, which is that over the speed on the edited timeline.
      expect(Math.abs(offset - at)).toBeLessThanOrEqual(HALF_SNAP_S / speed + FLOAT_SLACK);
    });
  });
});
