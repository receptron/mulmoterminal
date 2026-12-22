import { describe, it, expect } from "vitest";
import { memoryOf, planWrite, withStoredElsewhere, type SaveMemory } from "../../../src/components/gridLayoutToWrite";
import { MAX_TERMINALS, parseGridState, type Cell, type GridState } from "../../../src/components/gridTabs";
import { seededRandom } from "../../helpers/seededRandom";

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

/** What a tab holding `cells` stored, as another tab reads it back. */
const inStorage = (cells: Cell[]): GridState => {
  const read = parseGridState(JSON.stringify(grid(cells)));
  if (!read) throw new Error("the stored layout did not parse");
  return read;
};

const fixedId = (): string => id(999);
const write = (mine: GridState, stored: GridState | null, memory: SaveMemory): GridState => planWrite(mine, stored, memory, fixedId).layout;
const sessions = (state: GridState): Array<string | null> => state.cells.map((c) => c.session);

describe("planWrite: the layout", () => {
  it("writes this tab's grid as it is when storage holds nothing", () => {
    const mine = grid([cell(0, 1)]);
    expect(write(mine, null, memoryOf(mine))).toBe(mine);
  });

  it("writes this tab's grid as it is when no other tab changed anything", () => {
    const mine = grid([cell(0, 1), cell(1, 2), launch(2, 9)]);
    expect(write(mine, inStorage([cell(0, 1), cell(1, 2)]), memoryOf(mine))).toBe(mine);
  });

  // The issue: a tab that missed another's new cell wrote it away on its next change.
  it("keeps a cell another tab opened, after the cell it followed there", () => {
    const loaded = grid([cell(0, 1), cell(1, 3)]);
    const mine = grid([cell(0, 1), cell(1, 3), cell(2, 4), launch(3, 9)]);
    const written = write(mine, inStorage([cell(0, 1), cell(1, 2), cell(2, 3)]), memoryOf(loaded));

    expect(sessions(written)).toEqual([session(1), session(2), session(3), session(4), null]);
    expect(sessions(mine)).toEqual([session(1), session(3), session(4), null]); // this tab's grid is not touched
  });

  it("puts another tab's cell at the end when nothing it followed is here", () => {
    const mine = grid([cell(0, 1)]);
    expect(sessions(write(mine, inStorage([cell(0, 2), cell(1, 1)]), memoryOf(mine)))).toEqual([session(1), session(2)]);
  });

  it("gives a carried cell a uid no cell here has", () => {
    const mine = grid([cell(5, 1)], { expanded: 5 });
    const written = write(mine, inStorage([cell(0, 1), cell(1, 2)]), memoryOf(mine));

    expect(written.cells.map((c) => c.uid)).toEqual([5, 6]);
    expect(written.expanded).toBe(5);
    expect(written.nextUid).toBe(7);
  });

  it("leaves out a cell this tab closed that storage still holds", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    expect(sessions(write(grid([cell(1, 2)]), inStorage(loaded.cells), memoryOf(loaded)))).toEqual([session(2)]);
  });

  it("leaves out a cell another tab closed, and lets go of it if it was enlarged here", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    const written = write(grid(loaded.cells, { expanded: 0 }), inStorage([cell(1, 2)]), memoryOf(loaded));

    expect(sessions(written)).toEqual([session(2)]);
    expect(written.expanded).toBeNull();
  });

  it("moves to the last page there is when another tab closed enough cells", () => {
    const loaded = grid(Array.from({ length: 12 }, (_, i) => cell(i, i + 1)));
    expect(write(grid(loaded.cells, { page: 1 }), inStorage(loaded.cells.slice(0, 3)), memoryOf(loaded)).page).toBe(0);
  });

  it("keeps this tab's own new cell, which storage has never held", () => {
    const loaded = grid([cell(0, 1)]);
    expect(sessions(write(grid([cell(0, 1), cell(1, 2)]), inStorage(loaded.cells), memoryOf(loaded)))).toEqual([session(1), session(2)]);
  });

  // A cell keeps its id when it is started again on a new session.
  it("writes this tab's cell started again on a new session, not the session it replaced", () => {
    const loaded = grid([cell(0, 1)]);
    const written = write(grid([cell(0, 1, { session: session(7) })]), inStorage(loaded.cells), memoryOf(loaded));
    expect(sessions(written)).toEqual([session(7)]);
  });

  it("takes another tab's restart of a shared cell over the session this tab still shows", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    const written = write(loaded, inStorage([cell(0, 1, { session: session(3) }), cell(1, 2)]), memoryOf(loaded));

    expect(sessions(written)).toEqual([session(2), session(3)]);
    expect(new Set(written.cells.map((c) => c.id)).size).toBe(written.cells.length);
  });

  it("places a carried cell after the stored cell it followed, by session", () => {
    const loaded = grid([cell(0, 1)]);
    const stored = inStorage([cell(0, 1, { session: session(3) }), cell(1, 4)]);
    const written = write(grid([cell(0, 1, { session: session(2) })]), stored, memoryOf(loaded));
    expect(sessions(written)).toEqual([session(2), session(3), session(4)]);
  });

  it("keeps ids apart when both tabs started the same cell again", () => {
    const loaded = grid([cell(0, 1)]);
    const written = write(grid([cell(0, 1, { session: session(7) })]), inStorage([cell(0, 1, { session: session(3) })]), memoryOf(loaded));

    expect(sessions(written)).toEqual([session(7), session(3)]);
    expect(written.cells.map((c) => c.id)).toEqual([id(1), id(999)]);
  });

  // A layout stored before cells had ids gets new ones each time it is read.
  it("matches storage by session when its ids changed between reads", () => {
    const mine = grid([cell(0, 1), cell(1, 2)]);
    const storedWithOtherIds = inStorage([cell(0, 51, { session: session(1) }), cell(1, 52, { session: session(2) })]);
    expect(write(mine, storedWithOtherIds, memoryOf(mine))).toBe(mine);
  });

  // Two tabs can each adopt the same unplaced session; one cell for it is written, this tab's.
  it("carries no second cell for a session this tab already shows", () => {
    const mine = grid([cell(0, 1)]);
    expect(write(mine, inStorage([cell(0, 61, { session: session(1) })]), memoryOf(grid([])))).toBe(mine);
  });

  it("carries one cell for a session two stored cells hold", () => {
    const stored = inStorage([cell(0, 2), cell(1, 62, { session: session(2) })]);
    expect(sessions(write(grid([cell(0, 1)]), stored, memoryOf(grid([]))))).toEqual([session(1), session(2)]);
  });

  it("writes this tab's fields and order for a cell both have", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    const mine = grid([cell(1, 2, { parked: true }), cell(0, 1)]);
    expect(write(mine, inStorage([cell(0, 1, { cwd: "/elsewhere" }), cell(1, 2)]), memoryOf(loaded))).toBe(mine);
  });
});

// The memory carries what one save decided into the next.
describe("planWrite: across saves", () => {
  const run = (mine: GridState, stored: GridState | null, memory: SaveMemory, landed = true) => {
    const plan = planWrite(mine, stored, memory, fixedId);
    return { layout: plan.layout, memory: landed ? plan.memoryIfStored : plan.memoryIfRefused };
  };

  it("carries a session this tab closed once another tab reopens it", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    const closed = run(grid([cell(1, 2)]), inStorage(loaded.cells), memoryOf(loaded));
    const reopenedElsewhere = inStorage([cell(0, 2), cell(1, 40, { session: session(1) })]);
    const next = run(grid([cell(1, 2), launch(2, 9)]), reopenedElsewhere, closed.memory);
    expect(sessions(next.layout)).toEqual([session(2), session(1), null]);
  });

  // Another tab opened it again in a cell of its own, which outlives this tab's whatever ends that one (#4216).
  describe("a session another tab opened again in a cell of its own", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    const known = memoryOf(loaded, inStorage(loaded.cells));
    const theirs = cell(1, 40, { session: session(1) });
    const replaced = inStorage([cell(0, 2), theirs]);
    const withoutIt = grid([cell(1, 2)]);
    const idOf = (state: GridState) => state.cells.find((c) => c.session === session(1))?.id;

    it("is kept when this tab drops its own cell", () => {
      expect(idOf(run(withoutIt, replaced, known).layout)).toBe(id(40));
      expect(idOf(run(withoutIt, inStorage(loaded.cells), known).layout)).toBeUndefined();
    });

    it.each([true, false])("is kept through this tab's saves before the drop (stored: %s)", (landed) => {
      const first = run(loaded, replaced, known, landed);
      expect(idOf(first.layout)).toBe(id(40));
      const again = run(loaded, landed ? inStorage(first.layout.cells) : replaced, first.memory, landed);
      expect(idOf(again.layout)).toBe(id(40));
      const dropped = run(withoutIt, landed ? inStorage(again.layout.cells) : replaced, again.memory);
      expect(idOf(dropped.layout)).toBe(id(40));
    });

    it("is kept when this tab saved between the other's close and its opening", () => {
      const between = run(loaded, inStorage([cell(1, 2)]), known);
      expect(idOf(between.layout)).toBeUndefined();
      expect(idOf(run(withoutIt, replaced, between.memory).layout)).toBe(id(40));
    });

    it("is kept for a session this tab opened after it loaded", () => {
      const opened = run(loaded, inStorage([cell(1, 2)]), memoryOf(withoutIt, inStorage(withoutIt.cells)));
      expect(idOf(opened.layout)).toBe(id(1));
      expect(idOf(run(withoutIt, replaced, opened.memory).layout)).toBe(id(40));
    });

    it("goes when the other tab lets it go", () => {
      const first = run(loaded, replaced, known);
      expect(idOf(run(loaded, inStorage([cell(1, 2)]), first.memory).layout)).toBeUndefined();
    });

    // Its ids are made up at each read, so none says that a cell is another.
    it("is not seen in a layout stored before cells had ids", () => {
      const otherRead = inStorage([cell(0, 71, { session: session(1) }), cell(1, 72, { session: session(2) })]);
      expect(idOf(run(withoutIt, otherRead, memoryOf(loaded, otherRead)).layout)).toBeUndefined();
    });
  });

  it("leaves out the very cell this tab closed while storage still holds it", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    const refused = run(grid([cell(1, 2)]), inStorage(loaded.cells), memoryOf(loaded), false);
    const retried = run(grid([cell(1, 2)]), inStorage(loaded.cells), refused.memory);
    expect(sessions(retried.layout)).toEqual([session(2)]);
  });

  it("keeps a session this tab only carried, once it is opened here after another tab closed it", () => {
    const loaded = grid([cell(0, 1)]);
    const carried = run(loaded, inStorage([cell(0, 1), cell(1, 2)]), memoryOf(loaded));
    const resumed = grid([cell(0, 1), cell(1, 50, { session: session(2) })]);
    const first = run(resumed, inStorage([cell(0, 1)]), carried.memory);
    expect(sessions(first.layout)).toEqual([session(1), session(2)]);
    expect(sessions(run(resumed, inStorage(first.layout.cells), first.memory).layout)).toEqual([session(1), session(2)]);
  });

  it("does not carry back a session this tab closed while the write that removed it was refused", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    const refused = run(grid([cell(1, 2)]), inStorage(loaded.cells), memoryOf(loaded), false);
    const next = run(grid([cell(1, 2), launch(2, 9)]), inStorage(loaded.cells), refused.memory);
    expect(sessions(next.layout)).toEqual([session(2), null]);
  });

  it("keeps a cell another tab closed out of later writes while this tab still shows it", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    const first = run(loaded, inStorage([cell(1, 2)]), memoryOf(loaded));
    const second = run(grid([...loaded.cells, launch(2, 9)]), inStorage(first.layout.cells), first.memory);
    expect(sessions(second.layout)).toEqual([session(2), null]);
  });

  it("writes such a cell again once another tab stores it again", () => {
    const loaded = grid([cell(0, 1), cell(1, 2)]);
    const first = run(loaded, inStorage([cell(1, 2)]), memoryOf(loaded));
    const second = run(loaded, inStorage(loaded.cells), first.memory);
    expect(second.layout).toBe(loaded);
  });

  // Both tabs adopted one unplaced session; this tab's write was refused, then the other closed it.
  it("remembers what storage held when a refused write read it", () => {
    const loaded = grid([cell(0, 1)]);
    const mine = grid([cell(0, 1), cell(1, 2)]);
    const refused = run(mine, inStorage([cell(0, 1), cell(1, 72, { session: session(2) })]), memoryOf(loaded), false);
    expect(sessions(run(mine, inStorage(loaded.cells), refused.memory).layout)).toEqual([session(1)]);
  });

  it("keeps this tab's new cell after the browser refused the write that held it", () => {
    const loaded = grid([cell(0, 1)]);
    const mine = grid([cell(0, 1), cell(1, 2)]);
    const refused = run(mine, inStorage(loaded.cells), memoryOf(loaded), false);
    expect(sessions(run(mine, inStorage(loaded.cells), refused.memory).layout)).toEqual([session(1), session(2)]);
  });

  // The reader keeps MAX_TERMINALS running cells; one past them was never stored, so its absence is not a close.
  it("keeps this tab's cell the reader's cap left out of storage", () => {
    const shared = Array.from({ length: MAX_TERMINALS - 1 }, (_, i) => cell(i, i + 1));
    const loaded = grid(shared);
    const theirs = cell(MAX_TERMINALS - 1, 500);
    const mine = grid([...shared, cell(MAX_TERMINALS, 600)]);
    const first = run(mine, inStorage([...shared, theirs]), memoryOf(loaded));
    const second = run(mine, inStorage(first.layout.cells), first.memory);
    expect(second.layout.cells.some((c) => c.session === session(600))).toBe(true);
  });
});

// A remote terminal whose session id equals a local one is another conversation (#4157): the save
// tells the two apart by host as well as session.
describe("planWrite: a remote cell carrying a local session's id", () => {
  const remote = (uid: number, n: number): Cell => cell(uid, n, { remoteHost: "box" });

  it("carries the local cell another tab opened while this tab shows the remote one", () => {
    const loaded = grid([remote(0, 1)]);
    const layout = write(loaded, inStorage([remote(0, 1), cell(1, 2, { session: session(1) })]), memoryOf(loaded));
    expect(layout.cells.map((c) => [c.session, c.remoteHost ?? null])).toEqual([
      [session(1), "box"],
      [session(1), null],
    ]);
  });

  it("places a remote cell another tab opened after the cell it followed there, not by the local one's place", () => {
    const loaded = grid([cell(0, 3), cell(1, 1), cell(2, 4)]);
    const layout = write(loaded, inStorage([cell(0, 1), cell(1, 3), remote(2, 1), cell(3, 4)]), memoryOf(loaded));
    expect(layout.cells.map((c) => [c.session, c.remoteHost ?? null])).toEqual([
      [session(3), null],
      [session(1), "box"],
      [session(1), null],
      [session(4), null],
    ]);
  });

  it("places a cell another tab opened after the remote cell it followed, not after the local one", () => {
    const loaded = grid([cell(0, 1), cell(1, 3)]);
    const layout = write(loaded, inStorage([cell(0, 1), cell(1, 3), remote(2, 1), cell(3, 5)]), memoryOf(loaded));
    expect(layout.cells.map((c) => [c.session, c.remoteHost ?? null])).toEqual([
      [session(1), null],
      [session(3), null],
      [session(1), "box"],
      [session(5), null],
    ]);
  });

  it("carries both cells another tab opened on one session id from two hosts", () => {
    const loaded = grid([cell(0, 3)]);
    const layout = write(loaded, inStorage([cell(0, 3), cell(1, 1), remote(2, 1)]), memoryOf(loaded));
    expect(layout.cells.map((c) => [c.session, c.remoteHost ?? null])).toEqual([
      [session(3), null],
      [session(1), null],
      [session(1), "box"],
    ]);
  });

  it("drops the local cell another tab closed, and keeps the remote one with the same id", () => {
    const loaded = grid([cell(0, 1), remote(1, 1)]);
    const layout = write(loaded, inStorage([remote(1, 1)]), memoryOf(loaded));
    expect(layout.cells.map((c) => [c.session, c.remoteHost ?? null])).toEqual([[session(1), "box"]]);
  });
});

// Naming a session with its host must change nothing while no id is on two hosts: the result is
// the same as for the grid with every host taken off. Generated grids, from a fixed seed.
describe("planWrite: hosts change nothing without a shared id", () => {
  const SEED = 4157;
  const CASES = 2000;
  const remoteSession = (n: number) => n % 3 === 0;
  const unhosted = ({ remoteHost: _host, ...cell }: Cell): Cell => cell;
  const unhostedGrid = (state: GridState): GridState => ({ ...state, cells: state.cells.map(unhosted) });
  const keyed = (key: string) => (remoteSession(Number(key.slice(-12))) ? `box/${key}` : key);

  it(`agrees with the unhosted grid in every case (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const cellsOf = (): Cell[] =>
      Array.from({ length: random.below(7) }, (_unused, uid) => {
        const n = 1 + random.below(8);
        const at = random.fraction() < 0.15 ? launch(uid, 50 + uid) : cell(uid, n);
        return at.session !== null && remoteSession(n) ? { ...at, remoteHost: "box" } : at;
      });
    const setOf = () => new Set(Array.from({ length: random.below(4) }, () => session(1 + random.below(8))));
    const idsOf = () => new Map([...setOf()].map((key) => [key, id(1 + random.below(8))]));
    const mismatches = Array.from({ length: CASES }, () => {
      const mine = grid(cellsOf());
      const stored = random.fraction() < 0.15 ? null : inStorage(cellsOf());
      const bare: SaveMemory = { lastStored: setOf(), mineBefore: setOf(), closedHere: setOf(), closedElsewhere: setOf(), knownIds: idsOf() };
      const hosted: SaveMemory = {
        lastStored: new Set([...bare.lastStored].map(keyed)),
        mineBefore: new Set([...bare.mineBefore].map(keyed)),
        closedHere: new Set([...bare.closedHere].map(keyed)),
        closedElsewhere: new Set([...bare.closedElsewhere].map(keyed)),
        knownIds: new Map([...bare.knownIds].map(([key, cellId]) => [keyed(key), cellId])),
      };
      const withHosts = unhostedGrid(write(mine, stored, hosted));
      const withoutHosts = write(unhostedGrid(mine), stored === null ? null : unhostedGrid(stored), bare);
      return JSON.stringify(withHosts) === JSON.stringify(withoutHosts) ? 0 : 1;
    }).reduce((sum: number, miss) => sum + miss, 0);
    expect(mismatches).toBe(0);
  });
});

describe("withStoredElsewhere", () => {
  it("adds to what storage held the sessions both this grid and the other tab's write hold", () => {
    const memory = memoryOf(grid([cell(0, 1)]));
    const next = withStoredElsewhere(memory, grid([cell(0, 1), cell(1, 2), cell(2, 3)]), inStorage([cell(0, 1), cell(1, 2), cell(2, 4)]));
    expect([...next.lastStored].sort()).toEqual([session(1), session(2)]);
    expect(next.mineBefore).toBe(memory.mineBefore);
  });

  it("adds nothing for a write it cannot read", () => {
    const memory = memoryOf(grid([cell(0, 1)]));
    expect([...withStoredElsewhere(memory, grid([cell(0, 1), cell(1, 2)]), null).lastStored]).toEqual([session(1)]);
  });
});
