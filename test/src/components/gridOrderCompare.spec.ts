import { describe, it, expect } from "vitest";
import { compareByKeys, type CellOrderFacts, type OrderableCell } from "../../../src/components/gridOrderCompare.js";
import { isOccupied, orderCells, type Cell } from "../../../src/components/gridTabs.js";
import { BUILT_IN_ORDERS, customOrderMode, sanitizeGridOrders, type BuiltInOrder, type GridOrderKey } from "../../../common/gridOrder.js";
import type { AttentionStatus } from "../../../src/components/attentionStatus.js";
import { seededRandom } from "../../helpers/seededRandom.js";

const cell = (uid: number, cwd: string | null = null, launch = false): OrderableCell => ({ uid, cwd, launch });
const facts = (statusByUid: Record<number, AttentionStatus>, priorityByCwd: Record<string, number> = {}): CellOrderFacts => ({
  statusByUid,
  priorityByCwd,
  sinceByUid: {},
});

describe("compareByKeys", () => {
  it("orders by the rank a status sits in", () => {
    const keys: GridOrderKey[] = [{ by: "status", rank: [["working"], ["blocked", "done"]] }];
    const f = facts({ 1: "working", 2: "done", 3: "blocked" });
    expect(compareByKeys(keys, cell(1), cell(2), f)).toBeLessThan(0);
    expect(compareByKeys(keys, cell(2), cell(3), f)).toBe(0);
  });

  it("puts a state the order does not list after every listed one", () => {
    const keys: GridOrderKey[] = [{ by: "status", rank: [["done"]] }];
    expect(compareByKeys(keys, cell(1), cell(2), facts({ 1: "idle", 2: "done" }))).toBeGreaterThan(0);
  });

  it("reads a cell with no known status as idle", () => {
    const keys: GridOrderKey[] = [{ by: "status", rank: [["idle"], ["working"]] }];
    expect(compareByKeys(keys, cell(1), cell(2), facts({ 2: "working" }))).toBeLessThan(0);
  });

  it("ranks every launch cell alike, whatever status is recorded for it", () => {
    const keys: GridOrderKey[] = [{ by: "status", rank: [["blocked"], ["idle"]] }];
    expect(compareByKeys(keys, cell(1, null, true), cell(2, null, true), facts({ 1: "idle", 2: "blocked" }))).toBe(0);
  });

  it("ties two directories with no priority instead of answering NaN", () => {
    expect(compareByKeys([{ by: "priority" }], cell(1, "/a"), cell(2, "/b"), facts({}))).toBe(0);
    expect(compareByKeys([{ by: "priority" }], cell(1, "/a"), cell(2, null), facts({}, { "/a": 5 }))).toBeLessThan(0);
  });

  it("ties a priority that is not a number either way, as the subtraction did", () => {
    const f = facts({}, { "/a": Number.NaN, "/b": 3 });
    expect(compareByKeys([{ by: "priority" }], cell(1, "/a"), cell(2, "/b"), f)).toBe(0);
    expect(compareByKeys([{ by: "priority" }], cell(2, "/b"), cell(1, "/a"), f)).toBe(0);
  });

  it("falls through to the next key only on a tie", () => {
    const keys: GridOrderKey[] = [{ by: "status", rank: [["done"]] }, { by: "priority" }];
    const f = facts({ 1: "done", 2: "done", 3: "idle" }, { "/a": 9, "/b": 1, "/c": 0 });
    expect(compareByKeys(keys, cell(1, "/a"), cell(2, "/b"), f)).toBeGreaterThan(0);
    expect(compareByKeys(keys, cell(1, "/a"), cell(3, "/c"), f)).toBeLessThan(0);
  });

  it("answers 0 for no keys", () => {
    expect(compareByKeys([], cell(1, "/a"), cell(2, "/b"), facts({ 1: "working", 2: "blocked" }, { "/a": 9, "/b": 1 }))).toBe(0);
  });
});

interface Grid {
  cells: Cell[];
  statusByUid: Record<number, AttentionStatus>;
  priorityByCwd: Record<string, number>;
}

const sortedUids = (cells: readonly Cell[]): number[] => cells.map((c) => c.uid).sort((a, b) => a - b);

// The rules restated here rather than read from gridOrder.ts, so a mistake in the shared key
// lists or the comparator cannot agree with itself: attention-first is blocked, done, idle,
// working; an unknown status is idle; every launch cell ranks alike; priority is the directory's
// number, unset (or no directory) last.
const AUTO_RANK: Record<AttentionStatus, number> = { blocked: 0, done: 1, idle: 2, working: 3 };
const isLaunch = (c: Cell): boolean => !isOccupied(c);
const expectedKey = (mode: Exclude<BuiltInOrder, "manual">, grid: Grid, c: Cell): number => {
  if (mode === "priority") return c.cwd === null ? Infinity : (grid.priorityByCwd[c.cwd] ?? Infinity);
  return isLaunch(c) ? 0 : AUTO_RANK[grid.statusByUid[c.uid] ?? "idle"];
};

function checkNeighbours(mode: Exclude<BuiltInOrder, "manual">, grid: Grid, a: Cell, b: Cell): void {
  expect(Number(isLaunch(a))).toBeLessThanOrEqual(Number(isLaunch(b)));
  if (isLaunch(a) !== isLaunch(b)) return;
  const [ka, kb] = [expectedKey(mode, grid, a), expectedKey(mode, grid, b)];
  expect(ka).toBeLessThanOrEqual(kb);
  const manualIndex = (uid: number): number => grid.cells.findIndex((c) => c.uid === uid);
  if (ka === kb) expect(manualIndex(a.uid)).toBeLessThan(manualIndex(b.uid));
}

function checkOrder(mode: BuiltInOrder, grid: Grid): void {
  const ordered = orderCells(grid.cells, grid.statusByUid, mode, grid.priorityByCwd);
  expect(sortedUids(ordered)).toEqual(sortedUids(grid.cells));
  if (mode === "manual") {
    expect(ordered).toBe(grid.cells);
    return;
  }
  ordered.slice(1).forEach((b, i) => checkNeighbours(mode, grid, ordered[i], b));
}

describe("the statusChangedAt key", () => {
  const timed = (statusByUid: Record<number, AttentionStatus>, sinceByUid: Record<number, number | null>): CellOrderFacts => ({
    statusByUid,
    priorityByCwd: {},
    sinceByUid,
  });
  const NEWEST: GridOrderKey[] = [{ by: "statusChangedAt", newest: true }];
  const OLDEST: GridOrderKey[] = [{ by: "statusChangedAt", newest: false }];

  it("puts the most recent change first, or last when asked for oldest first", () => {
    const f = timed({ 1: "done", 2: "done" }, { 1: 100, 2: 200 });
    expect(compareByKeys(NEWEST, cell(2), cell(1), f)).toBeLessThan(0);
    expect(compareByKeys(OLDEST, cell(1), cell(2), f)).toBeLessThan(0);
  });

  it("never times a working cell: working ones tie, and come before every timed one", () => {
    const f = timed({ 1: "working", 2: "working", 3: "done" }, { 1: 100, 2: 999, 3: 50 });
    [NEWEST, OLDEST].forEach((keys) => {
      expect(compareByKeys(keys, cell(1), cell(2), f)).toBe(0);
      expect(compareByKeys(keys, cell(2), cell(3), f)).toBeLessThan(0);
    });
  });

  it("counts an unknown time as the oldest, still after the working cells", () => {
    const f = timed({ 1: "done", 2: "done", 3: "working" }, { 1: null, 2: 5 });
    expect(compareByKeys(NEWEST, cell(2), cell(1), f)).toBeLessThan(0);
    expect(compareByKeys(OLDEST, cell(1), cell(2), f)).toBeLessThan(0);
    expect(compareByKeys(OLDEST, cell(3), cell(1), f)).toBeLessThan(0);
  });

  it("reads a time that is not a finite number as unknown", () => {
    const f = timed({ 1: "done", 2: "done" }, { 1: Number.NaN, 2: 5 });
    expect(compareByKeys(NEWEST, cell(2), cell(1), f)).toBeLessThan(0);
    expect(compareByKeys(NEWEST, cell(1), cell(2), f)).toBeGreaterThan(0);
  });

  it("ranks every launch cell alike", () => {
    expect(compareByKeys(NEWEST, cell(1, null, true), cell(2, null, true), timed({}, { 1: 1, 2: 2 }))).toBe(0);
  });
});

// The order #3668 asked for, end to end: working cells on top in the order they were arranged, then
// blocked and done together by when they got there, newest first, then idle, then the launch cell.
describe("a user order through orderCells", () => {
  const orders = sanitizeGridOrders([
    {
      id: "working-first",
      label: "Working first",
      keys: [
        { by: "status", rank: [["working"], ["blocked", "done"], ["idle"]] },
        { by: "statusChangedAt", newest: true },
      ],
    },
  ]);
  const cells: Cell[] = [0, 1, 2, 3, 4, 5].map((uid) => ({ uid, id: `test-cell-${uid}`, session: `s${uid}`, cwd: null }));
  const launch: Cell = { uid: 6, id: "test-cell-6", session: null, cwd: null };
  const statusByUid: Record<number, AttentionStatus> = { 0: "idle", 1: "done", 2: "working", 3: "blocked", 4: "working", 5: "done" };
  const sinceByUid = { 0: 10, 1: 100, 2: 500, 3: 300, 4: 50, 5: 200 };

  it("orders as the issue describes", () => {
    const ordered = orderCells([launch, ...cells], statusByUid, customOrderMode("working-first"), {}, { gridOrders: orders, sinceByUid });
    expect(ordered.map((c) => c.uid)).toEqual([2, 4, 3, 5, 1, 0, 6]);
  });

  // A priority key in a user order reads the directory the same way the built-in order does: a
  // remote cell's path is its host's, so this machine's priority for it is not its rank (#4166).
  it("ranks a remote cell's directory as unset under a priority key", () => {
    const byPriority = sanitizeGridOrders([{ id: "by-priority", label: "By priority", keys: [{ by: "status", rank: [["idle"]] }, { by: "priority" }] }]);
    const inDirs: Cell[] = [
      { uid: 0, id: "test-cell-0", session: "s0", cwd: "/a", remoteHost: "box" },
      { uid: 1, id: "test-cell-1", session: "s1", cwd: "/b" },
      { uid: 2, id: "test-cell-2", session: "s2", cwd: "/a" },
    ];
    const ordered = orderCells(inDirs, {}, customOrderMode("by-priority"), { "/a": 1, "/b": 2 }, { gridOrders: byPriority, sinceByUid: {} });
    expect(ordered.map((c) => c.uid)).toEqual([2, 1, 0]);
  });

  it("leaves the cells as arranged when the chosen order is gone from the config", () => {
    const all = [launch, ...cells];
    expect(orderCells(all, statusByUid, customOrderMode("gone"), {}, { gridOrders: orders, sinceByUid })).toBe(all);
  });
});

// Generated grids, checked against what must hold for every built-in order: the result is a
// permutation, launch cells come last, the restated keys never decrease along it, and cells
// those keys cannot tell apart keep their manual order. The seed is fixed, so a failure replays as it is.
describe("orderCells over generated grids", () => {
  const STATUSES: AttentionStatus[] = ["blocked", "done", "idle", "working"];
  const DIRS = ["/a", "/b", "/c", "/d", null];
  // Every way a cell can be occupied without a session counts as occupied, so all of them are generated.
  const KINDS: ((i: number) => Omit<Cell, "uid" | "id" | "cwd">)[] = [
    () => ({ session: null }),
    (i) => ({ session: `s${i}` }),
    (i) => ({ session: `s${i}` }),
    () => ({ session: null, command: { source: "script", index: 0, label: "Build", cwd: "/x" } }),
    () => ({ session: null, launcher: { shell: true, label: "shell" } }),
    () => ({ session: null, autoStart: true }),
  ];
  const seed0 = 3668;
  const random = seededRandom(seed0);
  const rnd = (): number => random.fraction();
  const pick = <T>(xs: readonly T[]): T => random.pick(xs);

  const generate = (): Grid => {
    const cells: Cell[] = Array.from({ length: Math.floor(rnd() * 12) }, (_, i) => ({
      ...pick(KINDS)(i),
      uid: i * 3 + 1,
      id: `test-cell-${i}`,
      cwd: pick(DIRS),
    }));
    const statusByUid: Record<number, AttentionStatus> = {};
    cells.forEach((c) => {
      if (rnd() < 0.85) statusByUid[c.uid] = pick(STATUSES);
    });
    const priorityByCwd: Record<string, number> = {};
    ["/a", "/b", "/c", "/d"].forEach((d) => {
      if (rnd() < 0.6) priorityByCwd[d] = pick([-5, 0, 3, 10, 1e9]);
    });
    return { cells, statusByUid, priorityByCwd };
  };

  it(`holds the order's properties (seed ${seed0})`, () => {
    Array.from({ length: 2000 }).forEach(() => {
      const grid = generate();
      BUILT_IN_ORDERS.forEach((mode) => checkOrder(mode, grid));
    });
  });
});
