// What the server says of one cell changes that cell of the stored layout alone (#4216).
import { describe, expect, it } from "vitest";
import { changeStoredCell } from "../../../src/components/storedCellChange";
import { memoryOf } from "../../../src/components/gridLayoutToWrite";
import type { Cell, GridState } from "../../../src/components/gridTabs";

const [S, T, NEW] = ["5", "7", "9"].map((digit) => `${digit.repeat(8)}-0000-4000-8000-000000000000`) as [string, string, string];
const cellOf = (uid: number, id: string, session: string | null, more: Partial<Cell> = {}): Cell => ({ uid, id, session, cwd: "/w", ...more });
const gridOf = (...cells: Cell[]): GridState => ({ cells, expanded: 1, page: 0, nextUid: 9, sortMode: "manual" });
const [MINE, REST] = [cellOf(0, "mine", S), cellOf(1, "rest", T, { parked: true })];
const THEIRS = cellOf(4, "theirs", S, { cwd: "/theirs" });
const memory = memoryOf(gridOf(MINE, REST));

describe("changeStoredCell", () => {
  it("takes the cell out and leaves the rest as stored", () => {
    const change = changeStoredCell(gridOf(MINE, REST), memory, MINE, null);
    expect(change.layout).toEqual(gridOf(REST));
    expect([...change.memory.mineBefore, ...change.memory.lastStored]).toEqual([T, T]);
  });

  it("gives the cell its new session, and remembers that as this tab's", () => {
    const change = changeStoredCell(gridOf(MINE, REST), memory, MINE, { ...MINE, session: NEW });
    expect(change.layout).toEqual(gridOf({ ...MINE, session: NEW }, REST));
    expect([...change.memory.mineBefore]).toEqual([T, NEW]);
    expect([...change.memory.lastStored]).toEqual([T, NEW]);
  });

  it.each([null, { ...MINE, session: NEW }])("leaves another tab's cell for the session, and stops counting it as this tab's: %j", (now) => {
    const stored = gridOf(THEIRS, REST);
    const change = changeStoredCell(stored, memory, MINE, now);
    expect(change.layout).toEqual(stored);
    expect([...change.memory.mineBefore, ...change.memory.lastStored]).toEqual([T, T]);
  });

  it("leaves the cell when another tab has started it on another session, or it is another host's", () => {
    [cellOf(0, "mine", NEW), cellOf(0, "mine", S, { remoteHost: "far" })].forEach((other) => {
      expect(changeStoredCell(gridOf(other, REST), memory, MINE, null).layout).toEqual(gridOf(other, REST));
    });
  });
});
