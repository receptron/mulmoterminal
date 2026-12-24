// #4072: only a change the sort made by itself is one whose mounts must not take the keyboard.
import { describe, it, expect } from "vitest";
import { broughtByAdditions, sortAloneChangedScreen, type ScreenSnapshot } from "../../../src/components/sortAloneChangedScreen";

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

// A cell added ahead on a sorted grid pushes others onto the page (#4288).
describe("broughtByAdditions", () => {
  const added = { storedIds: ["a", "x", "b", "c", "d"], shownIds: ["d", "a"] };

  it("names the cells that were there before and are now on screen, not the added one", () => {
    expect(broughtByAdditions(screen(), screen(added))).toEqual(["d"]);
    expect(broughtByAdditions(screen(), screen({ ...added, shownIds: ["x", "a"] }))).toEqual([]);
  });

  it.each([
    { name: "a page turn", after: { page: 1 } },
    { name: "a zoom", after: { zoomedUid: 3 } },
    { name: "a sort the user picked", after: { sortMode: "priority" } },
    { name: "a cell closed with it", after: { storedIds: ["a", "x", "c", "d"] } },
    { name: "a cell moved with it", after: { storedIds: ["b", "x", "a", "c", "d"] } },
  ])("names none for $name", ({ after }) => {
    expect(broughtByAdditions(screen(), screen({ ...added, ...after }))).toEqual([]);
  });
});
