// #4072: only a change the sort made by itself is one whose mounts must not take the keyboard.
import { describe, it, expect } from "vitest";
import { broughtByOthers, sortAloneChangedScreen, type ScreenSnapshot } from "../../../src/components/sortAloneChangedScreen";
import { PAGE_SIZE } from "../../../src/components/gridTabs";

const screen = (over: Partial<ScreenSnapshot> = {}): ScreenSnapshot => ({
  page: 0,
  zoomedUid: null,
  listMode: true,
  sortMode: "auto",
  claimedSession: null,
  storedIds: ["a", "b", "c", "d"],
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
    { name: "an inserted cell", after: { storedIds: ["a", "b", "c", "d", "e"], shownIds: ["a", "e"] } },
    { name: "a removed cell", after: { storedIds: ["b", "c", "d"], shownIds: ["b", "c"] } },
    { name: "a manual move", after: { storedIds: ["c", "a", "b", "d"], shownIds: ["c", "a"] } },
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

// A link following its cell turns the page inside the reorder that moved the cell (#4123).
describe("sortAloneChangedScreen with a page the sort turned", () => {
  const turned = screen({ page: 1, shownIds: ["d", "a"] });
  it("counts a reorder with a page turned to follow it as the sort's", () => {
    expect(sortAloneChangedScreen(screen(), turned, true)).toBe(true);
  });
  it("still counts the same page turn as the user's when nothing says the sort turned it", () => {
    expect(sortAloneChangedScreen(screen(), turned)).toBe(false);
  });
  it("still counts every other change as the user's", () => {
    const others = [{ zoomedUid: 3 }, { listMode: false }, { sortMode: "priority" }, { claimedSession: "s-1" }, { storedIds: ["a", "b", "c"] }];
    others.forEach((over) => expect(sortAloneChangedScreen(screen(), { ...turned, ...over }, true)).toBe(false));
  });
});

// A cell added or gone brings others onto the page (#4288).
describe("broughtByOthers", () => {
  const added = { storedIds: ["a", "x", "b", "c", "d"], shownIds: ["d", "a"] };
  const gone = { storedIds: ["b", "c", "d"], shownIds: ["b", "c"] };

  it("names the cells that were there before and are now on screen, not the added one", () => {
    expect(broughtByOthers(screen(), screen(added), false)).toEqual(["d"]);
    expect(broughtByOthers(screen(), screen({ ...added, shownIds: ["x", "a"] }), true)).toEqual([]);
  });

  it("names the one that comes for a cell that is gone only while the keyboard stays in a tile", () => {
    expect(broughtByOthers(screen(), screen(gone), true)).toEqual(["c"]);
    expect(broughtByOthers(screen(), screen(gone), false)).toEqual([]);
  });

  it("names those of the page before when the last one is gone, and not when that page was gone to", () => {
    const ids = Array.from({ length: PAGE_SIZE + 1 }, (_, n) => `c${n}`);
    const before = screen({ page: 1, storedIds: ids, shownIds: ["c9"] });
    const closed = screen({ storedIds: ids.slice(1), shownIds: ["c9", "c1"] });
    expect(broughtByOthers(before, closed, true)).toEqual(["c1"]);
    expect(broughtByOthers(before, closed, false)).toEqual([]);
    const turned = screen({ storedIds: ids, shownIds: ["c9", "c1"] });
    expect(broughtByOthers(before, turned, true)).toEqual([]);
  });

  it("names it when the added cell took another's place", () => {
    expect(broughtByOthers(screen(), screen({ storedIds: ["a", "c", "d", "x"], shownIds: ["a", "c"] }), false)).toEqual(["c"]);
  });

  it.each([
    { name: "a page turn", after: { page: 1 } },
    { name: "a zoom", after: { zoomedUid: 3 } },
    { name: "a sort the user picked", after: { sortMode: "priority" } },
  ])("names none for $name", ({ after }) => {
    expect(broughtByOthers(screen(), screen({ ...added, ...after }), true)).toEqual([]);
  });
});
