import { describe, it, expect } from "vitest";
import { withOtherTabsCells } from "../../../src/components/gridLayoutFromOtherTab";
import { parseGridState, type Cell, type GridState, type SortMode } from "../../../src/components/gridTabs";
import type { RunCommand } from "../../../src/components/runCommand";

// A tab takes another tab's write (#4091). What the other tab stored arrives the way the storage
// listener hands it over: written whole, then read back by parseGridState.
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const session = (n: number): string => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;

const running = (uid: number, n: number, extra: Partial<Cell> = {}): Cell => ({ uid, id: id(n), session: session(n), cwd: "/p", ...extra });
const launch = (uid: number, n: number): Cell => ({ uid, id: id(n), session: null, cwd: null });
const command: RunCommand = { source: "script", index: 0, label: "build", cwd: "/p" };
const commandCell = (uid: number, n: number): Cell => ({ uid, id: id(n), session: null, cwd: "/p", command });

const grid = (cells: Cell[], view: Partial<GridState> = {}): GridState => ({
  cells,
  expanded: null,
  page: 0,
  nextUid: Math.max(0, ...cells.map((cell) => cell.uid + 1)),
  sortMode: "manual",
  ...view,
});

/** What another tab holding `cells` writes, as this tab reads it. */
const otherTab = (cells: Cell[], sortMode: SortMode = "manual"): GridState => {
  const read = parseGridState(JSON.stringify(grid(cells, { sortMode })));
  if (!read) throw new Error("the other tab's write did not parse");
  return read;
};

const sessions = (state: GridState): Array<string | null> => state.cells.map((cell) => cell.session);

describe("withOtherTabsCells", () => {
  it("takes a cell another tab added, keeping this tab's cells as they are", () => {
    const x = running(0, 1);
    const current = grid([x, launch(1, 9)]);
    const next = withOtherTabsCells(current, otherTab([running(5, 1), running(6, 2)]));

    expect(sessions(next)).toEqual([session(1), session(2), null]);
    expect(next.cells[0]).toBe(x); // the same cell, so its terminal is not remounted
    expect(next.cells[1]).toMatchObject({ id: id(2), uid: 2 });
    expect(next.nextUid).toBe(3);
  });

  it("changes nothing for a write that holds what this tab already has", () => {
    const current = grid([running(3, 1), running(7, 2, { agent: "codex" }), launch(8, 9)], { expanded: 7, page: 0 });
    expect(withOtherTabsCells(current, otherTab([running(0, 1), running(1, 2, { agent: "codex" })]))).toBe(current);
  });

  it("drops a cell closed in the other tab, and lets go of it if it was enlarged here", () => {
    const current = grid([running(0, 1), running(1, 2), launch(2, 9)], { expanded: 1 });
    const next = withOtherTabsCells(current, otherTab([running(0, 1)]));

    expect(sessions(next)).toEqual([session(1), null]);
    expect(next.expanded).toBeNull();
  });

  it("keeps this tab's enlarged cell and page when they are still there", () => {
    const cells = Array.from({ length: 12 }, (_, i) => running(i, i + 1));
    const current = grid(cells, { expanded: 10, page: 1 });
    const next = withOtherTabsCells(current, otherTab([...cells, running(99, 50)]));

    expect(next.expanded).toBe(10);
    expect(next.page).toBe(1);
  });

  it("moves to the last page there is when the other tab's write has fewer", () => {
    const cells = Array.from({ length: 12 }, (_, i) => running(i, i + 1));
    const next = withOtherTabsCells(grid(cells, { page: 1 }), otherTab(cells.slice(0, 3)));
    expect(next.page).toBe(0);
  });

  it("takes the other tab's order and its sort mode", () => {
    const current = grid([running(0, 1), running(1, 2), running(2, 3)]);
    const next = withOtherTabsCells(current, otherTab([running(0, 3), running(1, 1), running(2, 2)], "auto"));

    expect(next.cells.map((cell) => cell.uid)).toEqual([2, 0, 1]);
    expect(next.sortMode).toBe("auto");
  });

  it("keeps the launch cell last when the other tab adds cells", () => {
    const current = grid([running(0, 1), launch(1, 9)]);
    const next = withOtherTabsCells(current, otherTab([running(0, 1), running(1, 2), running(2, 3)]));
    expect(sessions(next)).toEqual([session(1), session(2), session(3), null]);
  });

  it("keeps a command cell after the cell it followed", () => {
    const build = commandCell(1, 8);
    const current = grid([running(0, 1), build, running(2, 2), launch(3, 9)]);
    const next = withOtherTabsCells(current, otherTab([running(0, 2), running(1, 1), running(2, 3)]));

    expect(next.cells.map((cell) => cell.id)).toEqual([id(2), id(1), id(8), id(3), id(9)]);
    expect(next.cells[2]).toBe(build);
  });

  it("puts a command cell after an earlier kept cell when the one it followed was closed", () => {
    const current = grid([running(0, 1), running(1, 2), commandCell(2, 8), running(3, 3)]);
    const next = withOtherTabsCells(current, otherTab([running(0, 1), running(1, 3)]));
    expect(next.cells.map((cell) => cell.id)).toEqual([id(1), id(8), id(3)]);
  });

  it("keeps a command cell first when it was first", () => {
    const current = grid([commandCell(0, 8), running(1, 1), running(2, 2)]);
    const next = withOtherTabsCells(current, otherTab([running(0, 2), running(1, 1)]));
    expect(next.cells.map((cell) => cell.id)).toEqual([id(8), id(2), id(1)]);
  });

  it("updates what the other tab changed on a cell, under the same uid", () => {
    const current = grid([running(4, 1, { parked: true })]);
    const next = withOtherTabsCells(current, otherTab([running(0, 1, { cwd: "/q" })]));

    expect(next.cells[0]).toEqual({ uid: 4, id: id(1), session: session(1), cwd: "/q", launcher: null }); // unparked: the key is gone
  });

  it("keeps what this tab's cell carries without storing it", () => {
    const current = grid([running(4, 1, { autoStart: true, launchChoice: { provider: "anthropic", model: "m" } })]);
    const next = withOtherTabsCells(current, otherTab([running(0, 1, { cwd: "/q" })]));

    expect(next.cells[0]).toMatchObject({ uid: 4, cwd: "/q", autoStart: true, launchChoice: { provider: "anthropic", model: "m" } });
  });

  it("gives two cells the other tab added two new uids", () => {
    const current = grid([running(6, 1)]);
    const next = withOtherTabsCells(current, otherTab([running(0, 2), running(1, 1), running(2, 3)]));

    expect(next.cells.map((cell) => cell.uid)).toEqual([7, 6, 8]);
    expect(next.nextUid).toBe(9);
  });

  it("empties the grid down to this tab's own cells when the other tab closed every one", () => {
    const current = grid([running(0, 1), running(1, 2), launch(2, 9)], { expanded: 0 });
    const next = withOtherTabsCells(current, otherTab([]));

    expect(sessions(next)).toEqual([null]);
    expect(next.expanded).toBeNull();
  });
});
