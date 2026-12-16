// #4072: only a change the sort made by itself is one whose mounts must not take the keyboard.
import { describe, it, expect } from "vitest";
import { sortAloneChangedScreen, type ScreenSnapshot } from "../../../src/components/sortAloneChangedScreen";

const screen = (over: Partial<ScreenSnapshot> = {}): ScreenSnapshot => ({
  page: 0,
  zoomedUid: null,
  listMode: true,
  sortMode: "auto",
  claimedSession: null,
  storedCells: ["a:session", "b:session", "c:session", "d:empty"],
  shownIds: ["a", "b"],
  ...over,
});

describe("sortAloneChangedScreen", () => {
  it("is true when the sort brought a cell onto the screen", () => {
    expect(sortAloneChangedScreen(screen(), screen({ shownIds: ["c", "a"] }))).toBe(true);
  });

  it("is true for a reorder within the screen", () => {
    expect(sortAloneChangedScreen(screen(), screen({ shownIds: ["b", "a"] }))).toBe(true);
  });

  // A zoomed grid shows every cell, so a reorder there mounts nothing; it still moves a tile.
  it("is true for a reorder under a zoom that stayed on the same cell", () => {
    const zoomed = { zoomedUid: 3, shownIds: ["a", "b", "c", "d"] };
    expect(sortAloneChangedScreen(screen(zoomed), screen({ ...zoomed, shownIds: ["b", "a", "c", "d"] }))).toBe(true);
  });

  it("is false when the screen did not change", () => {
    expect(sortAloneChangedScreen(screen(), screen())).toBe(false);
  });

  it.each([
    { name: "a page turn", after: { page: 1, shownIds: ["c", "d"] } },
    { name: "a zoom", after: { zoomedUid: 3, shownIds: ["a", "b", "c", "d"] } },
    { name: "a view mode switch", after: { listMode: false, shownIds: ["b", "a"] } },
    { name: "a sort mode the user picked", after: { sortMode: "priority", shownIds: ["c", "a"] } },
    { name: "a collection claiming a cell", after: { claimedSession: "s-1", shownIds: ["a", "b", "d"] } },
    { name: "an inserted cell", after: { storedCells: ["a:session", "b:session", "c:session", "d:empty", "e:session"], shownIds: ["a", "e"] } },
    { name: "a removed cell", after: { storedCells: ["b:session", "c:session", "d:empty"], shownIds: ["b", "c"] } },
    { name: "a manual move", after: { storedCells: ["c:session", "a:session", "b:session", "d:empty"], shownIds: ["c", "a"] } },
    {
      name: "a launch in a cell's own form",
      after: { storedCells: ["a:session", "b:session", "c:session", "d:launcher"], shownIds: ["d", "a"] },
    },
  ])("is false for $name", ({ after }) => {
    expect(sortAloneChangedScreen(screen(), screen(after))).toBe(false);
  });

  it("is false when the zoom moves to another cell", () => {
    const zoomed = { zoomedUid: 3, shownIds: ["a", "b", "c", "d"] };
    expect(sortAloneChangedScreen(screen(zoomed), screen({ ...zoomed, zoomedUid: 4, shownIds: ["b", "a", "c", "d"] }))).toBe(false);
  });

  it("is false when leaving a zoom, which showed every cell", () => {
    expect(sortAloneChangedScreen(screen({ zoomedUid: 3, shownIds: ["a", "b", "c", "d"] }), screen())).toBe(false);
  });
});
