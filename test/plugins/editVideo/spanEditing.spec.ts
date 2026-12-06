import { describe, it, expect } from "vitest";
import { cutSpan, restoreSpan } from "../../../plugins/editVideo/spanEditing";
import { MAX_CLIPS, type Clip, type VideoEdit } from "../../../plugins/editVideo/edit";
import { outputTimeOfSpan } from "../../../plugins/editVideo/timeline";

const edit = (clips: Clip[]): VideoEdit => ({ videoPath: "/v/talk.mp4", clips, texts: [{ text: "Hi", start: 0, end: 1, position: "bottom" }] });
const clip = (start: number, end: number, speed = 1): Clip => ({ start, end, speed });

describe("cutSpan", () => {
  it("takes the span out of the clip that plays it, keeping both sides at its speed", () => {
    expect(cutSpan(edit([clip(0, 10, 2)]), 3, 5).clips).toEqual([clip(0, 3, 2), clip(5, 10, 2)]);
  });

  it("cuts across several clips, and drops a clip the span covers", () => {
    expect(cutSpan(edit([clip(0, 4), clip(4, 6), clip(6, 10)]), 3, 7).clips).toEqual([clip(0, 3), clip(7, 10)]);
  });

  it("cuts every clip that plays the span, wherever it is in the edit", () => {
    expect(cutSpan(edit([clip(10, 20), clip(0, 15)]), 12, 14).clips).toEqual([clip(10, 12), clip(14, 20), clip(0, 12), clip(14, 15)]);
  });

  it("leaves the text alone", () => {
    expect(cutSpan(edit([clip(0, 10)]), 1, 2).texts).toEqual(edit([]).texts);
  });

  it.each([
    ["a span no clip plays", 20, 30],
    ["an empty span", 3, 3],
    ["a backwards span", 5, 3],
    ["a span that is not a number", Number.NaN, 3],
    ["a span to infinity", 0, Number.POSITIVE_INFINITY],
  ])("changes nothing for %s", (_name, start, end) => {
    const before = edit([clip(0, 10)]);
    expect(cutSpan(before, start, end).clips).toEqual(before.clips);
  });

  it("never cuts the last of the edit", () => {
    const before = edit([clip(2, 4)]);
    expect(cutSpan(before, 0, 10)).toBe(before);
  });

  it("refuses a cut that would split past the clip limit", () => {
    const many = edit(Array.from({ length: MAX_CLIPS }, (_unused, at) => clip(at * 10, at * 10 + 5)));
    expect(cutSpan(many, 1, 2)).toBe(many);
  });

  it("leaves no sliver shorter than a hundredth of a second", () => {
    expect(cutSpan(edit([clip(0, 10)]), 0.004, 5).clips).toEqual([clip(5, 10)]);
  });
});

describe("restoreSpan", () => {
  it("puts a cut part back between its neighbours, as one clip with them", () => {
    expect(restoreSpan(edit([clip(0, 3), clip(5, 10)]), 3, 5).clips).toEqual([clip(0, 10)]);
  });

  it("brings back only what no clip plays", () => {
    expect(restoreSpan(edit([clip(0, 4), clip(8, 10)]), 2, 9).clips).toEqual([clip(0, 10)]);
  });

  it("joins a piece only to a neighbour at normal speed", () => {
    expect(restoreSpan(edit([clip(0, 3, 2), clip(5, 10)]), 3, 5).clips).toEqual([clip(0, 3, 2), clip(3, 10)]);
  });

  it("keeps two clips the user split apart as two", () => {
    expect(restoreSpan(edit([clip(0, 5), clip(5, 8), clip(9, 10)]), 8, 9).clips).toEqual([clip(0, 5), clip(5, 10)]);
  });

  it("puts a piece before the first clip when nothing comes before it in the source", () => {
    expect(restoreSpan(edit([clip(5, 10)]), 1, 2).clips).toEqual([clip(1, 2), clip(5, 10)]);
  });

  it("puts a piece after the clip that ends closest before it, in a reordered edit", () => {
    expect(restoreSpan(edit([clip(20, 30), clip(0, 5)]), 6, 8).clips).toEqual([clip(20, 30), clip(0, 5), clip(6, 8)]);
  });

  it("changes nothing when every part is already played", () => {
    const before = edit([clip(0, 10)]);
    expect(restoreSpan(before, 2, 3)).toBe(before);
  });

  it.each([
    ["an empty span", 3, 3],
    ["a backwards span", 5, 3],
    ["a span that is not a number", 1, Number.NaN],
  ])("changes nothing for %s", (_name, start, end) => {
    const before = edit([clip(0, 1)]);
    expect(restoreSpan(before, start, end)).toBe(before);
  });

  it("undoes a cut of a line: the span plays again, at the same place in the edit", () => {
    const before = edit([clip(0, 4), clip(6, 12)]);
    const cut = cutSpan(before, 8, 9);
    expect(outputTimeOfSpan(cut.clips, 8, 9)).toBeNull();
    const back = restoreSpan(cut, 8, 9);
    expect(back.clips).toEqual(before.clips);
  });
});
