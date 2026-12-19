import { describe, expect, it } from "vitest";
import { adoptOfficeGrid, viewOf, withView } from "../../../src/components/officePlace";
import { MAX_TERMINALS, type Cell, type GridState } from "../../../src/components/gridTabs";

const cell = (uid: number, session: string | null, cwd = "/w"): Cell => ({ uid, id: `test-cell-${uid}`, session, cwd });
const grid = (cells: Cell[], extra: Partial<GridState> = {}): GridState => ({
  cells,
  nextUid: cells.reduce((max, existing) => Math.max(max, existing.uid), 0) + 1,
  page: 0,
  expanded: null,
  sortMode: "manual",
  ...extra,
});

describe("a place's view of the grid", () => {
  it("is what it has enlarged and the page it is on", () => {
    expect(viewOf(grid([cell(1, "a")], { expanded: 1, page: 2 }))).toEqual({ expanded: 1, page: 2 });
  });

  it("is put back over the cells as they are now", () => {
    const now = grid([cell(1, "a"), cell(2, "b")], { expanded: 2, page: 1 });
    expect(withView(now, { expanded: 1, page: 0 })).toEqual({ ...now, expanded: 1, page: 0 });
  });

  it("enlarges nothing when the cell it had enlarged was closed meanwhile", () => {
    expect(withView(grid([cell(2, "b")], { expanded: 2 }), { expanded: 1, page: 0 }).expanded).toBeNull();
  });

  it("does not go back to a page that cells closed meanwhile left empty", () => {
    expect(withView(grid([cell(1, "a")]), { expanded: null, page: 2 }).page).toBe(0);
  });

  it("hands the state back untouched when nothing differs", () => {
    const now = grid([cell(1, "a")], { expanded: 1 });
    expect(withView(now, { expanded: 1, page: 0 })).toBe(now);
  });
});

describe("adoptOfficeGrid", () => {
  // A remote terminal with the same session id is not that conversation (#4152): the conversation gets its own cell.
  it("does not count a remote cell with the same session id as already holding the conversation", () => {
    const before = grid([{ ...cell(0, "b"), remoteHost: "box" }]);
    const { state, shown } = adoptOfficeGrid(before, grid([cell(0, "b")], { expanded: 0 }));
    expect(state.cells.map((each) => [each.session, each.remoteHost ?? null])).toEqual([
      ["b", "box"],
      ["b", null],
    ]);
    expect(shown).toBe(state.cells[1]?.uid);
  });

  it.each([
    ["a remote conversation the grid holds only locally", undefined, "box"],
    ["conversations from two different hosts", "box", "other"],
  ])("does not merge %s", (_name, gridHost, officeHost) => {
    const before = grid([gridHost === undefined ? cell(0, "b") : { ...cell(0, "b"), remoteHost: gridHost }]);
    const { state, shown } = adoptOfficeGrid(before, grid([{ ...cell(0, "b"), remoteHost: officeHost }], { expanded: 0 }));
    expect(state.cells.map((each) => each.remoteHost ?? null)).toEqual([gridHost ?? null, officeHost]);
    expect(shown).toBe(state.cells[1]?.uid);
  });

  it("names the grid's cell when it holds the same remote conversation", () => {
    const before = grid([{ ...cell(5, "b"), remoteHost: "box" }]);
    const { state, shown } = adoptOfficeGrid(before, grid([{ ...cell(0, "b"), remoteHost: "box" }], { expanded: 0 }));
    expect(state).toBe(before);
    expect(shown).toBe(5);
  });

  it("adds the conversations the grid does not hold, and keeps the grid's own view", () => {
    const before = grid([cell(1, "a", "/repo")], { expanded: 1, page: 0 });
    const { state, shown } = adoptOfficeGrid(before, grid([cell(0, "b"), cell(1, "c")], { expanded: 1 }));
    expect(state.cells.map((existing) => existing.session)).toEqual(["a", "b", "c"]);
    expect([state.expanded, state.page]).toEqual([1, 0]);
    expect(shown).toBe(state.cells[2]?.uid);
    expect(new Set(state.cells.map((existing) => existing.uid)).size).toBe(3);
  });

  it("names the grid's own cell when it already holds the conversation the office showed", () => {
    const before = grid([cell(5, "b")]);
    const { state, shown } = adoptOfficeGrid(before, grid([cell(0, "b")], { expanded: 0 }));
    expect(state).toBe(before);
    expect(shown).toBe(5);
  });

  it("leaves behind a chat nothing was said in, and an empty tile", () => {
    const before = grid([cell(1, "a")]);
    const office = grid([cell(0, null), { uid: 1, id: "test-cell-1", session: null, cwd: null }], { expanded: 0 });
    expect(adoptOfficeGrid(before, office)).toEqual({ state: before, shown: null, left: [] });
  });

  it("hands back the ones it had no room for, and none it placed or found", () => {
    const nearly = grid(Array.from({ length: MAX_TERMINALS - 1 }, (_unused, index) => cell(index, `s${index}`)));
    const { state, left } = adoptOfficeGrid(nearly, grid([cell(0, "s3"), cell(1, "x"), cell(2, "y")]));
    expect(state.cells).toHaveLength(MAX_TERMINALS);
    expect(left.map((kept) => kept.session)).toEqual(["y"]);
  });

  it("adds none past the grid's limit", () => {
    const full = grid(Array.from({ length: MAX_TERMINALS }, (_unused, index) => cell(index, `s${index}`)));
    const extra = cell(0, "extra");
    expect(adoptOfficeGrid(full, grid([extra], { expanded: 0 }))).toEqual({ state: full, shown: null, left: [extra] });
  });
});
