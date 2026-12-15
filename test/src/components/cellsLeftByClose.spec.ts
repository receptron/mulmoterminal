// Which cells the server's cell-close push drops (#4073).
import { describe, it, expect } from "vitest";
import { cellsLeftByClose } from "../../../src/components/cellsLeftByClose";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import type { Cell } from "../../../src/components/gridTabs";

const S = "11111111-1111-1111-1111-111111111111";
const OTHER = "22222222-2222-2222-2222-222222222222";
const cell = (uid: number, session: string | null, extra: Partial<Cell> = {}): Cell => ({ uid, id: `c${uid}`, session, cwd: null, ...extra });
const none = (): boolean => false;
const connectedOnly =
  (...uids: number[]) =>
  (slot: string): boolean =>
    uids.some((uid) => slot === cellSlotKey(`c${uid}`));

describe("cellsLeftByClose", () => {
  it("drops a cell showing the session whose terminal never connected", () => {
    expect(cellsLeftByClose([cell(1, S)], S, none)).toEqual([1]);
  });

  // It hears the same decision in its exit frame and closes itself, through its own teardown.
  it("leaves a connected cell to its exit frame", () => {
    expect(cellsLeftByClose([cell(1, S)], S, connectedOnly(1))).toEqual([]);
  });

  it("drops every unconnected cell showing the session, and only those", () => {
    const cells = [cell(1, S), cell(2, OTHER), cell(3, S), cell(4, null), cell(5, S)];
    expect(cellsLeftByClose(cells, S, connectedOnly(3))).toEqual([1, 5]);
  });

  // A remote host's session ids belong to another server; this push says nothing about them.
  it("leaves a remote host's cell alone even under the same id", () => {
    expect(cellsLeftByClose([cell(1, S, { remoteHost: "lab" })], S, none)).toEqual([]);
  });

  it.each([
    { name: "an empty grid", cells: [] },
    { name: "a grid without the session", cells: [cell(1, OTHER), cell(2, null)] },
  ])("drops nothing from $name", ({ cells }) => {
    expect(cellsLeftByClose(cells, S, none)).toEqual([]);
  });

  it("drops nothing for an empty session id", () => {
    expect(cellsLeftByClose([cell(1, null), cell(2, S)], "", none)).toEqual([]);
  });
});
