// Which cells the server's cell-close push drops (#4073).
import { describe, it, expect } from "vitest";
import { cellsAfterScreen, cellsLeftByClose, markedCellsShown, marksStillHeld } from "../../../src/components/cellsLeftByClose";
import type { Cell } from "../../../src/components/gridTabs";

const S = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
const cell = (uid: number, session: string | null, extra: Partial<Cell> = {}): Cell => ({ uid, id: `c${uid}`, session, cwd: null, ...extra });
const uidsOf = (cells: Cell[]): number[] => cells.map((c) => c.uid);
const unconnected = (): boolean => false;
const opening = (c: Cell): boolean => c.opened === true;

describe("cellsLeftByClose", () => {
  it("drops the cell showing the session", () => {
    expect(uidsOf(cellsLeftByClose([cell(1, S)], S, unconnected, opening))).toEqual([1]);
  });

  it("drops every cell showing the session, and only those", () => {
    const cells = [cell(1, S), cell(2, OTHER), cell(3, S), cell(4, null), cell(5, S)];
    expect(uidsOf(cellsLeftByClose(cells, S, unconnected, opening))).toEqual([1, 3, 5]);
  });

  // A remote host's session ids belong to another server; this push says nothing about them.
  it("leaves a remote host's cell alone even under the same id", () => {
    expect(cellsLeftByClose([cell(1, S, { remoteHost: "lab" }), cell(2, S, { remoteHost: "" })], S, unconnected, opening).map((c) => c.uid)).toEqual([2]);
  });

  // The notice can still be on its way when the user opens the conversation again (#4216).
  it("leaves the cell the session has just been opened in", () => {
    expect(uidsOf(cellsLeftByClose([cell(1, S, { opened: true }), cell(2, S)], S, unconnected, opening))).toEqual([2]);
  });

  it.each([
    { name: "an empty grid", cells: [] },
    { name: "a grid without the session", cells: [cell(1, OTHER), cell(2, null)] },
  ])("drops nothing from $name", ({ cells }) => {
    expect(cellsLeftByClose(cells, S, unconnected, opening)).toEqual([]);
  });

  it("drops nothing for an empty session id", () => {
    expect(cellsLeftByClose([cell(1, null), cell(2, S)], "", unconnected, opening)).toEqual([]);
  });

  // A connected cell hears its own exit frame; the push is only for a cell with no connection.
  it("leaves a connected cell to its own frame", () => {
    const cells = [cell(1, S), cell(2, S), cell(3, S)];
    expect(uidsOf(cellsLeftByClose(cells, S, (c) => c.uid === 2, opening))).toEqual([1, 3]);
  });
});

describe("cellsAfterScreen", () => {
  const ordered = [1, 2, 3, 4, 5, 6].map((uid) => cell(uid, null));
  const pick = (...uids: number[]) => ordered.filter((c) => uids.includes(c.uid));

  it.each([
    { name: "a middle page", shown: [3, 4], after: [5, 6] },
    { name: "the first page", shown: [1, 2], after: [3, 4, 5, 6] },
    { name: "the last page", shown: [5, 6], after: [] },
    // A claimed collection cell rendered beside the page: nothing before it may move either.
    { name: "a page plus a later claimed cell", shown: [1, 2, 5], after: [6] },
    { name: "every cell (a zoomed grid)", shown: [1, 2, 3, 4, 5, 6], after: [] },
    { name: "nothing on screen", shown: [], after: [1, 2, 3, 4, 5, 6] },
  ])("on $name, leaves only $after", ({ shown, after }) => {
    expect(uidsOf(cellsAfterScreen(ordered, pick(...shown)))).toEqual(after);
  });

  it("follows the display order, not the uids", () => {
    const reordered = [ordered[4], ordered[0], ordered[2]].flatMap((c) => (c ? [c] : []));
    expect(uidsOf(cellsAfterScreen(reordered, pick(1)))).toEqual([3]);
  });
});

describe("markedCellsShown", () => {
  const marks = [{ uid: 1, session: S }];
  it("names a marked cell about to be shown that still holds the closed session", () => {
    expect(uidsOf(markedCellsShown(marks, [cell(1, S), cell(2, S)]))).toEqual([1]);
  });
  it.each([
    { name: "the cell is not shown", shown: [cell(2, S)] },
    { name: "the cell holds another session now", shown: [cell(1, OTHER)] },
    { name: "the cell holds no session", shown: [cell(1, null)] },
    { name: "nothing is shown", shown: [] },
  ])("names nothing when $name", ({ shown }) => {
    expect(markedCellsShown(marks, shown)).toEqual([]);
  });
  it("names nothing without marks", () => {
    expect(markedCellsShown([], [cell(1, S)])).toEqual([]);
  });
});

describe("marksStillHeld", () => {
  it("keeps a mark whose cell still holds the session, and drops the rest", () => {
    const marks = [
      { uid: 1, session: S },
      { uid: 2, session: S },
      { uid: 3, session: S },
    ];
    expect(marksStillHeld(marks, [cell(1, S), cell(2, OTHER)])).toEqual([{ uid: 1, session: S }]);
  });
  it("keeps nothing from an empty grid", () => {
    expect(marksStillHeld([{ uid: 1, session: S }], [])).toEqual([]);
  });
});
