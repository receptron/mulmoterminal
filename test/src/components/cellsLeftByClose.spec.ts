// Which cells the server's cell-close push drops (#4073).
import { describe, it, expect } from "vitest";
import { cellsLeftByClose } from "../../../src/components/cellsLeftByClose";
import type { Cell } from "../../../src/components/gridTabs";

const S = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
const cell = (uid: number, session: string | null, extra: Partial<Cell> = {}): Cell => ({ uid, id: `c${uid}`, session, cwd: null, ...extra });
const uidsOf = (cells: Cell[]): number[] => cells.map((c) => c.uid);
const unconnected = (): boolean => false;

describe("cellsLeftByClose", () => {
  it("drops the cell showing the session", () => {
    expect(uidsOf(cellsLeftByClose([cell(1, S)], S, unconnected))).toEqual([1]);
  });

  it("drops every cell showing the session, and only those", () => {
    const cells = [cell(1, S), cell(2, OTHER), cell(3, S), cell(4, null), cell(5, S)];
    expect(uidsOf(cellsLeftByClose(cells, S, unconnected))).toEqual([1, 3, 5]);
  });

  // A remote host's session ids belong to another server; this push says nothing about them.
  it("leaves a remote host's cell alone even under the same id", () => {
    expect(cellsLeftByClose([cell(1, S, { remoteHost: "lab" }), cell(2, S, { remoteHost: "" })], S, unconnected).map((c) => c.uid)).toEqual([2]);
  });

  it.each([
    { name: "an empty grid", cells: [] },
    { name: "a grid without the session", cells: [cell(1, OTHER), cell(2, null)] },
  ])("drops nothing from $name", ({ cells }) => {
    expect(cellsLeftByClose(cells, S, unconnected)).toEqual([]);
  });

  it("drops nothing for an empty session id", () => {
    expect(cellsLeftByClose([cell(1, null), cell(2, S)], "", unconnected)).toEqual([]);
  });

  // A connected cell hears its own exit frame; the push is only for a cell with no connection.
  it("leaves a connected cell to its own frame", () => {
    const cells = [cell(1, S), cell(2, S), cell(3, S)];
    expect(uidsOf(cellsLeftByClose(cells, S, (c) => c.uid === 2))).toEqual([1, 3]);
  });
});
