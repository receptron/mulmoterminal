// #4072: only a reorder the sort made by itself is one whose entrants must not take the keyboard.
import { describe, it, expect } from "vitest";
import { sortReorderEntrants, type ScreenSnapshot } from "../../../src/components/sortReorderEntrants";

const screen = (over: Partial<ScreenSnapshot> = {}): ScreenSnapshot => ({
  page: 0,
  zoomed: false,
  sortMode: "auto",
  claimedSession: null,
  cellIds: ["a", "b", "c", "d"],
  shownIds: ["a", "b"],
  ...over,
});

describe("sortReorderEntrants", () => {
  it("names the cells a sort brought onto the screen", () => {
    expect(sortReorderEntrants(screen(), screen({ shownIds: ["c", "a"] }))).toEqual(["c"]);
  });

  it("answers an empty list for a reorder within the screen", () => {
    expect(sortReorderEntrants(screen(), screen({ shownIds: ["b", "a"] }))).toEqual([]);
  });

  it("answers null when the screen did not change", () => {
    expect(sortReorderEntrants(screen(), screen())).toBeNull();
  });

  it.each([
    { name: "a page turn", after: { page: 1, shownIds: ["c", "d"] } },
    { name: "a zoom", after: { zoomed: true, shownIds: ["a", "b", "c", "d"] } },
    { name: "a sort mode the user picked", after: { sortMode: "priority", shownIds: ["c", "a"] } },
    { name: "a collection claiming a cell", after: { claimedSession: "s-1", shownIds: ["a", "b", "d"] } },
    { name: "a launch", after: { cellIds: ["a", "b", "c", "d", "e"], shownIds: ["a", "e"] } },
    { name: "a close", after: { cellIds: ["b", "c", "d"], shownIds: ["b", "c"] } },
    { name: "a manual move", after: { cellIds: ["c", "a", "b", "d"], shownIds: ["c", "a"] } },
  ])("answers null for $name", ({ after }) => {
    expect(sortReorderEntrants(screen(), screen(after))).toBeNull();
  });

  it("answers null when leaving a zoom, which shows every cell", () => {
    expect(sortReorderEntrants(screen({ zoomed: true, shownIds: ["a", "b", "c", "d"] }), screen())).toBeNull();
  });
});
