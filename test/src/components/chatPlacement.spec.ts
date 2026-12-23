import { describe, it, expect } from "vitest";
import { takeAttachFocusHold } from "../../../src/composables/useTerminalConnections";
import { cellSlotKey } from "../../../src/components/cellSlotKey";
import { withChat } from "../../../src/components/chatPlacement";
import { MAX_TERMINALS, type Cell, type GridState } from "../../../src/components/gridTabs";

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

  describe("the keyboard", () => {
    const heldFor = (more: object, cells: Cell[]) => {
      const placed = withChat(gridOf(cells), { ...chat, ...more }, "/spawn");
      return takeAttachFocusHold(cellSlotKey(placed?.cells.find((c) => c.session === SESSION)?.id ?? ""));
    };
    const here = [cellOf(0, { session: SESSION })];

    it.each([
      { name: "a spawned chat", more: {}, cells: [] },
      { name: "a new cell for a reopened session", more: { resumedIn: "/worktree" }, cells: [] },
      { name: "a cell opened again", more: { resumedIn: "/worktree" }, cells: here },
    ])("stays with the screen in front of the grid, and else goes to the cell: $name", ({ more, cells }) => {
      expect(heldFor({ ...more, behind: true }, cells)).toBe(true);
      expect(heldFor(more, cells)).toBe(false);
    });

    it("is not held back for a cell that stays as it is", () => {
      expect(heldFor({ behind: true }, here)).toBe(false);
    });
  });
});
