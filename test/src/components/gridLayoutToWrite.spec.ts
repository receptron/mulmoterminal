import { describe, it, expect } from "vitest";
import { cellKey, layoutToWrite, type SeenCells } from "../../../src/components/gridLayoutToWrite";
import { parseGridState, type Cell, type GridState } from "../../../src/components/gridTabs";

// What a tab writes over what another tab stored since (#4091). The stored side arrives as
// parseGridState reads it, which is how the save reads storage.
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const session = (n: number): string => `11111111-1111-4111-8111-${String(n).padStart(12, "0")}`;

const cell = (uid: number, n: number, extra: Partial<Cell> = {}): Cell => ({ uid, id: id(n), session: session(n), cwd: "/p", ...extra });
const launch = (uid: number, n: number): Cell => ({ uid, id: id(n), session: null, cwd: null });

const grid = (cells: Cell[], view: Partial<GridState> = {}): GridState => ({
  cells,
  expanded: null,
  page: 0,
  nextUid: Math.max(0, ...cells.map((c) => c.uid + 1)),
  sortMode: "manual",
  ...view,
});

/** What another tab holding `cells` stored, as this tab reads it back. */
const inStorage = (cells: Cell[]): GridState => {
  const read = parseGridState(JSON.stringify(grid(cells)));
  if (!read) throw new Error("the stored layout did not parse");
  return read;
};

/** This tab met `stored` cells in storage and held `mine` sessions in its grid. */
const seen = (stored: Cell[], mine: Cell[] = stored): SeenCells => ({
  storedCells: new Set(stored.map(cellKey)),
  mineSessions: new Set(mine.flatMap((c) => (c.session === null ? [] : [c.session]))),
});

const sessions = (state: GridState): Array<string | null> => state.cells.map((c) => c.session);

describe("layoutToWrite", () => {
  it("writes this tab's grid as it is when storage holds nothing", () => {
    const mine = grid([cell(0, 1)]);
    expect(layoutToWrite(mine, null, seen([]))).toBe(mine);
  });

  it("writes this tab's grid as it is when no other tab changed anything", () => {
    const mine = grid([cell(0, 1), cell(1, 2), launch(2, 9)]);
    expect(layoutToWrite(mine, inStorage([cell(0, 1), cell(1, 2)]), seen([cell(0, 1), cell(1, 2)]))).toBe(mine);
  });

  // The issue: a tab that missed another's new cell wrote it away on its next change.
  it("keeps a cell another tab opened, after the cell it followed there", () => {
    const met = [cell(0, 1), cell(1, 3)];
    const mine = grid([cell(0, 1), cell(1, 3), cell(2, 4), launch(3, 9)]);
    const written = layoutToWrite(mine, inStorage([cell(0, 1), cell(1, 2), cell(2, 3)]), seen(met));

    expect(sessions(written)).toEqual([session(1), session(2), session(3), session(4), null]);
    expect(sessions(mine)).toEqual([session(1), session(3), session(4), null]); // this tab's grid is not touched
  });

  it("puts another tab's cell at the end when nothing it followed is here", () => {
    const written = layoutToWrite(grid([cell(0, 1)]), inStorage([cell(0, 2), cell(1, 1)]), seen([cell(0, 1)]));
    expect(sessions(written)).toEqual([session(1), session(2)]);
  });

  it("gives a carried cell a uid no cell here has", () => {
    const mine = grid([cell(5, 1)], { expanded: 5 });
    const written = layoutToWrite(mine, inStorage([cell(0, 1), cell(1, 2)]), seen([cell(0, 1)]));

    expect(written.cells.map((c) => c.uid)).toEqual([5, 6]);
    expect(written.expanded).toBe(5);
    expect(written.nextUid).toBe(7);
  });

  it("leaves out a cell this tab closed that storage still holds", () => {
    const met = [cell(0, 1), cell(1, 2)];
    const written = layoutToWrite(grid([cell(1, 2)]), inStorage(met), seen(met));
    expect(sessions(written)).toEqual([session(2)]);
  });

  it("leaves out a cell another tab closed, and lets go of it if it was enlarged here", () => {
    const met = [cell(0, 1), cell(1, 2)];
    const written = layoutToWrite(grid(met, { expanded: 0 }), inStorage([cell(1, 2)]), seen(met));

    expect(sessions(written)).toEqual([session(2)]);
    expect(written.expanded).toBeNull();
  });

  it("moves to the last page there is when another tab closed enough cells", () => {
    const met = Array.from({ length: 12 }, (_, i) => cell(i, i + 1));
    const written = layoutToWrite(grid(met, { page: 1 }), inStorage(met.slice(0, 3)), seen(met));
    expect(written.page).toBe(0);
  });

  it("keeps this tab's own new cell, which storage has never held", () => {
    const met = [cell(0, 1)];
    const written = layoutToWrite(grid([cell(0, 1), cell(1, 2)]), inStorage(met), seen(met));
    expect(sessions(written)).toEqual([session(1), session(2)]);
  });

  // A cell keeps its id when it is closed and started again: the new session is a new cell to storage.
  it("keeps a cell started again on a new session under the id storage saw before", () => {
    const met = [cell(0, 1)];
    const restarted = cell(0, 1, { session: session(7) });
    const written = layoutToWrite(grid([restarted]), inStorage([]), seen(met));
    expect(sessions(written)).toEqual([session(7)]);
  });

  // A layout stored before cells had ids gets new ones each time it is read.
  it("matches storage by session when its ids changed between reads", () => {
    const mine = grid([cell(0, 1), cell(1, 2)]);
    const storedWithOtherIds = inStorage([cell(0, 51, { session: session(1) }), cell(1, 52, { session: session(2) })]);
    expect(layoutToWrite(mine, storedWithOtherIds, seen([cell(0, 1), cell(1, 2)]))).toBe(mine);
  });

  it("does not carry back a session this tab closed, even under another id", () => {
    const closedHere = cell(0, 1);
    const written = layoutToWrite(
      grid([cell(1, 2)]),
      inStorage([cell(0, 51, { session: session(1) }), cell(1, 2)]),
      seen([cell(1, 2)], [closedHere, cell(1, 2)]),
    );
    expect(sessions(written)).toEqual([session(2)]);
  });

  // Two tabs can each adopt the same unplaced session; one cell for it is written, this tab's.
  it("carries no second cell for a session this tab already shows", () => {
    const mine = grid([cell(0, 1)]);
    expect(layoutToWrite(mine, inStorage([cell(0, 61, { session: session(1) })]), seen([]))).toBe(mine);
  });

  it("carries one cell for a session two stored cells hold", () => {
    const stored = inStorage([cell(0, 2), cell(1, 62, { session: session(2) })]);
    const written = layoutToWrite(grid([cell(0, 1)]), stored, seen([]));
    expect(sessions(written)).toEqual([session(1), session(2)]);
  });

  it("writes this tab's fields and order for a cell both have", () => {
    const met = [cell(0, 1), cell(1, 2)];
    const mine = grid([cell(1, 2, { parked: true }), cell(0, 1)]);
    expect(layoutToWrite(mine, inStorage([cell(0, 1, { cwd: "/elsewhere" }), cell(1, 2)]), seen(met))).toBe(mine);
  });
});
