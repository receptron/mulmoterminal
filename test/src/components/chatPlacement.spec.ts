import { describe, it, expect } from "vitest";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { whileRemovingWorktree } from "../../../src/components/worktreeRemovals";
import { withCell, withChat, withRestoredCell } from "../../../src/components/chatPlacement";
import { MAX_TERMINALS, type Cell, type GridState, type NewCell } from "../../../src/components/gridTabs";

const SESSION = "33333333-3333-4333-8333-333333333333";
const cellOf = (uid: number, more: Partial<Cell> = {}): Cell => ({ uid, id: `cell-${uid}`, session: `s-${uid}`, cwd: "/w", ...more });
const gridOf = (cells: Cell[]): GridState => ({ cells, expanded: null, page: 0, sortMode: "manual", nextUid: cells.length });
const full = (more: Partial<Cell> = {}) => gridOf(Array.from({ length: MAX_TERMINALS }, (_, i) => cellOf(i, i === 0 ? more : {})));
const chat = { id: SESSION, agent: "codex", draft: false } as const;

describe("withChat", () => {
  it("gives a spawned chat a cell at the end, in the directory the server spawns in", () => {
    const placed = withChat(gridOf([cellOf(0)]), chat, "/spawn");
    expect(placed?.cells.at(-1)).toMatchObject({ uid: 1, session: SESSION, cwd: "/spawn", agent: "codex" });
    expect(placed?.cells.at(-1)).not.toHaveProperty("opened");
  });

  it("gives a reopened session a cell opened by the user in its own directory", () => {
    const placed = withChat(gridOf([cellOf(0)]), { ...chat, resumedIn: "/worktree" }, "/spawn");
    expect(placed?.cells.at(-1)).toMatchObject({ uid: 1, session: SESSION, cwd: "/worktree", opened: true });
  });

  it("leaves the enlarged cell and the page for a chat placed aside", () => {
    const grid = { ...gridOf(Array.from({ length: 9 }, (_, i) => cellOf(i))), expanded: 1 };
    expect(withChat(grid, chat, "/spawn")).toMatchObject({ expanded: 9, page: 1 });
    const placed = withChat(grid, { ...chat, aside: true }, "/spawn");
    expect(placed).toMatchObject({ expanded: 1, page: 0 });
    expect(placed?.cells.at(-1)).toMatchObject({ uid: 9, session: SESSION });
  });

  it("keeps the grid of a spawned chat that has a cell", () => {
    const grid = gridOf([cellOf(0, { session: SESSION })]);
    expect(withChat(grid, chat, "/spawn")).toBe(grid);
  });

  it.each([{}, { resumedIn: "/worktree" }])("has no place for a new cell in a full grid: %o", (more) => {
    expect(withChat(full(), { ...chat, ...more }, "/spawn")).toBeNull();
  });

  it("opens a session again in its place in a full grid", () => {
    const placed = withChat(full({ session: SESSION }), { ...chat, resumedIn: "/worktree" }, "/spawn");
    expect(placed?.cells).toHaveLength(MAX_TERMINALS);
    expect(placed?.cells[0]).toMatchObject({ uid: MAX_TERMINALS, session: SESSION, cwd: "/worktree", opened: true });
  });
});

describe("withCell", () => {
  const asked = (more: Partial<NewCell> = {}): NewCell => ({ session: SESSION, cwd: "/asked", ...more });

  it("adds a cell after the one it was asked from for a session with no cell here", () => {
    const placed = withCell(gridOf([cellOf(0), cellOf(1)]), 0, asked());
    expect(placed?.uid).toBe(2);
    expect(placed?.grid.cells.map((cell) => cell.uid)).toEqual([0, 2, 1]);
    expect(placed?.grid.cells[1]).toMatchObject({ session: SESSION, opened: true });
  });

  it("opens the session again in the cell it has, whose settings stay", () => {
    const placed = withCell(gridOf([cellOf(0, { session: SESSION, account: "second" }), cellOf(1)]), 1, asked());
    expect(placed?.uid).toBe(2);
    expect(placed?.grid.cells.map((cell) => cell.uid)).toEqual([2, 1]);
    expect(placed?.grid.cells[0]).toMatchObject({ session: SESSION, cwd: "/asked", account: "second", opened: true });
  });

  it.each<[string, Partial<Cell>, Partial<NewCell>]>([
    ["remote here, local asked", { remoteHost: "lx" }, {}],
    ["local here, remote asked", {}, { remoteHost: "lx" }],
    ["another host", { remoteHost: "other" }, { remoteHost: "lx" }],
  ])("takes the same id on another host for another session: %s", (_name, here, more) => {
    expect(withCell(gridOf([cellOf(0, { session: SESSION, ...here })]), 0, asked(more))?.grid.cells).toHaveLength(2);
  });

  it("does not take a cell with no session yet for one that has none either", () => {
    expect(withCell(gridOf([cellOf(0, { session: null, autoStart: true })]), 0, asked({ session: null, autoStart: true }))?.grid.cells).toHaveLength(2);
  });

  it("goes to the cell a session has in a full grid, and has no place for another", () => {
    expect(withCell(full({ session: SESSION }), 0, asked())).toMatchObject({ uid: MAX_TERMINALS });
    expect(withCell(full(), 0, asked())).toBeNull();
  });

  it("has no place for a session whose cell is being removed with its worktree", async () => {
    const grid = gridOf([cellOf(0, { session: SESSION })]);
    await whileRemovingWorktree(cellSlotKey("cell-0"), async () => {
      expect(withCell(grid, 0, asked())).toBeNull();
      expect(withRestoredCell(grid, 0, asked())).toBeNull();
    });
    expect(withCell(grid, 0, asked())).not.toBeNull();
  });

  it("leaves the cell as it is for one restored from a stored layout", () => {
    const grid = gridOf([cellOf(0, { session: SESSION })]);
    expect(withRestoredCell(grid, 0, asked())).toEqual({ grid, uid: 0 });
    expect(withRestoredCell(gridOf([cellOf(0)]), 0, asked())?.grid.cells[1]).not.toHaveProperty("opened");
  });
});
