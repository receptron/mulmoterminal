// What the server says of one cell changes that cell of the stored layout alone (#4216).
import { describe, expect, it } from "vitest";
import { changeStoredCell } from "../../../src/components/storedCellChange";
import { memoryOf, planWrite, type SaveMemory } from "../../../src/components/gridLayoutToWrite";
import { closeCell, MAX_TERMINALS, parseGridState, setSession, type Cell, type GridState } from "../../../src/components/gridTabs";
import { isRecord } from "../../../common/isRecord";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";

const uuid = (n: number): string => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const [S, T, NEW] = [uuid(5), uuid(7), uuid(9)];
const cellOf = (uid: number, id: string, session: string | null, more: Partial<Cell> = {}): Cell => ({ uid, id, session, cwd: "/w", ...more });
const gridOf = (...cells: Cell[]): GridState => ({ cells, expanded: 1, page: 0, nextUid: 9, sortMode: "manual" });
const [MINE, REST] = [cellOf(0, uuid(101), S), cellOf(1, uuid(102), T, { parked: true })];
const THEIRS = cellOf(4, uuid(103), S, { cwd: "/theirs", openedAt: 5 });
const memory = memoryOf(gridOf(MINE, REST));
const change = (stored: unknown, cell: Cell, now: Cell | null, zoomed: Cell | null = null) => {
  const answer = changeStoredCell(JSON.stringify(stored), memory, { cell, now, zoomed, others: [REST] });
  if (!answer) throw new Error("nothing stored");
  const layout: unknown = JSON.parse(answer.text);
  return { layout, reloaded: parseGridState(answer.text), memory: answer.memory };
};

const idsIn = (layout: unknown): unknown[] =>
  isRecord(layout) && Array.isArray(layout.cells) ? layout.cells.map((cell) => (isRecord(cell) ? cell.id : null)) : [];

describe("changeStoredCell", () => {
  it("takes the cell out and leaves the rest as stored", () => {
    const { layout, memory: after } = change(gridOf(MINE, REST), MINE, null);
    expect(layout).toEqual(gridOf(REST));
    expect([...after.mineBefore, ...after.lastStored]).toEqual([T, T]);
  });

  it("gives the cell its new session, and remembers that as this tab's", () => {
    const { layout, memory: after } = change(gridOf(MINE, REST), MINE, { ...MINE, session: NEW });
    expect(layout).toEqual(gridOf({ ...MINE, session: NEW }, REST));
    expect([...after.mineBefore]).toEqual([T, NEW]);
    expect([...after.lastStored]).toEqual([T, NEW]);
  });

  // A cell another tab's app placed by itself carries no opening, and one opened here before must not outrank it.
  it("lets a later save carry the session another tab has a cell for by then", () => {
    const opened = { ...MINE, openedAt: 5 };
    const answer = changeStoredCell(JSON.stringify(gridOf(opened, REST)), memoryOf(gridOf(opened, REST)), {
      cell: opened,
      now: null,
      zoomed: null,
      others: [REST],
    });
    if (!answer) throw new Error("nothing stored");
    const placedElsewhere = cellOf(4, uuid(103), S);
    expect(planWrite(gridOf(REST), gridOf(REST, placedElsewhere), answer.memory).layout.cells.map(({ session }) => session)).toEqual([T, S]);
  });

  it("leaves another tab's cell for the session, and stops counting it as this tab's", () => {
    const stored = gridOf(THEIRS, REST);
    const { layout, memory: after } = change(stored, MINE, null);
    expect(layout).toEqual(stored);
    expect([...after.mineBefore, ...after.lastStored]).toEqual([T, T]);
  });

  // A shell relaunched in both tabs: each has a new session, and the old one is gone or another tab's.
  it.each([
    { how: "opened it again", there: [THEIRS] },
    { how: "started its cell on another", there: [cellOf(4, MINE.id, uuid(11), { openedAt: 5 })] },
    { how: "closed it", there: [] },
  ])("stores this tab's new session beside what is there when another tab $how", ({ there }) => {
    const now = { ...MINE, session: NEW, openedAt: 6 };
    const { layout, reloaded, memory: after } = change(gridOf(...there, REST), MINE, now);
    expect(layout).toMatchObject({
      cells: [...there, REST, { session: NEW }].map(({ session }) => ({ session, id: expect.stringMatching(/^[0-9a-f-]{36}$/) })),
    });
    expect(reloaded?.cells.map(({ id }) => id)).toEqual(idsIn(layout));
    expect(reloaded?.cells.map(({ session }) => session)).toEqual([...there.map(({ session }) => session), T, NEW]);
    expect([after.mineBefore.has(NEW), after.lastStored.has(NEW), after.openings.get(NEW)]).toEqual([true, true, 6]);
  });

  // The server's word drops one of two cells here for a session; closing the other must not bring it back as another tab's.
  it.each([
    { how: "both are stored", stored: true },
    { how: "only the one dropped is", stored: false },
  ])("still knows the session of the other cell that has it when $how", ({ stored }) => {
    const twin = cellOf(4, uuid(103), S, { openedAt: 5 });
    const grid = gridOf(MINE, twin, REST);
    const raw = JSON.stringify(stored ? grid : gridOf(MINE, REST));
    const answer = changeStoredCell(raw, memoryOf(grid), { cell: MINE, now: null, zoomed: null, others: [twin, REST] });
    if (!answer) throw new Error("nothing stored");
    expect([answer.memory.mineBefore.has(S), answer.memory.lastStored.has(S), answer.memory.openings.get(S)]).toEqual([true, stored, 5]);
    const saved = (cells: Cell[]) => planWrite(gridOf(...cells), parseGridState(answer.text), answer.memory).layout.cells.map(({ session }) => session);
    expect(saved([twin, REST])).toEqual([S, T]);
    expect(saved([REST])).toEqual([T]);
  });

  // One of two cells for a session has left storage; what is said of it must not fall on the other.
  describe("a cell gone from storage whose session another cell here has", () => {
    const twin = cellOf(4, uuid(103), S, { openedAt: 5 });
    const older = { ...MINE, openedAt: 1 };
    const stored = JSON.stringify(gridOf(older, REST));
    const cellsAfter = (now: Cell | null) => {
      const answer = changeStoredCell(stored, memoryOf(gridOf(older, twin, REST)), { cell: twin, now, zoomed: null, others: [older, REST] });
      return JSON.parse(answer?.text ?? "null").cells;
    };

    it.each([
      { how: "is dropped again", now: null },
      { how: "is answered late", now: { ...twin, cwd: "/late" } },
    ])("leaves the other as it is when it $how", ({ now }) => {
      expect(cellsAfter(now)).toEqual(gridOf(older, REST).cells);
    });

    it("does not enlarge the other in its place", () => {
      const raw = JSON.stringify({ ...gridOf(older, REST), expanded: REST.uid });
      const answer = changeStoredCell(raw, memoryOf(gridOf(older, twin, REST)), { cell: REST, now: null, zoomed: twin, others: [older, twin] });
      expect(JSON.parse(answer?.text ?? "null")).toMatchObject({ cells: [{ id: older.id }], expanded: null });
    });

    it("changes only what the answer did under an id storage gave it, with this tab's id on another cell", () => {
      const renamed = { ...twin, id: uuid(150) };
      const holdsItsId = cellOf(7, twin.id, NEW);
      const raw = JSON.stringify(gridOf(older, renamed, holdsItsId, REST));
      const others = [older, REST];
      const answer = changeStoredCell(raw, memoryOf(gridOf(older, twin, REST)), { cell: twin, now: { ...twin, cwd: "/late" }, zoomed: null, others });
      expect(JSON.parse(answer?.text ?? "null").cells).toEqual(gridOf(older, { ...renamed, cwd: "/late" }, holdsItsId, REST).cells);
    });

    it("gives it a new session and place under the id storage gave it", () => {
      const renamed: Cell = { ...twin, id: uuid(150), parked: true };
      const now = { ...twin, session: NEW, cwd: "/late", openedAt: 9 };
      const raw = JSON.stringify(gridOf(older, renamed, REST));
      const answer = changeStoredCell(raw, memoryOf(gridOf(older, twin, REST)), { cell: twin, now, zoomed: null, others: [older, REST] });
      expect(JSON.parse(answer?.text ?? "null").cells).toEqual(gridOf(older, { ...renamed, session: NEW, cwd: "/late", openedAt: 9 }, REST).cells);
    });

    it("still finds it under an id storage gave it", () => {
      const renamed = JSON.stringify(gridOf(older, { ...twin, id: uuid(150) }, REST));
      const answer = changeStoredCell(renamed, memoryOf(gridOf(older, twin, REST)), { cell: twin, now: null, zoomed: null, others: [older, REST] });
      expect(JSON.parse(answer?.text ?? "null").cells).toEqual(gridOf(older, REST).cells);
    });
  });

  // Another tab holds the session opened between two of its openings here; its row is neither of them.
  it.each([{ now: null }, { now: { ...MINE, openedAt: 2, cwd: "/late" } }])("leaves a row of an earlier opening under another id: $now", ({ now }) => {
    const stored = gridOf(cellOf(3, uuid(103), S, { openedAt: 1 }), REST, cellOf(4, uuid(104), S, { openedAt: 3 }));
    expect(change(stored, { ...MINE, openedAt: 2 }, now).layout).toEqual(stored);
  });

  it("knows its own row by id when a tab of an older version took its opening off", () => {
    expect(change(gridOf(MINE, REST), { ...MINE, openedAt: 2 }, null).layout).toEqual(gridOf(REST));
  });

  // Answered off screen with a session another tab has a cell for.
  describe.each([
    { from: "a cell waiting for its session", cell: { ...MINE, session: null } },
    { from: "a cell that had another session", cell: MINE },
    { from: "a cell gone from storage", cell: { ...MINE, id: uuid(120), session: uuid(20) } },
  ])("a session with a stored cell, answered to $from", ({ from, cell }) => {
    const now = { ...cell, session: NEW, openedAt: 6 };
    const rows = from === "a cell gone from storage" ? [REST] : [cell, REST];

    it.each([
      { opened: "before", openedAt: 5, kept: now.id },
      { opened: "after", openedAt: 7, kept: uuid(103) },
    ])("keeps one cell for it, the later, when that one was opened $opened", ({ openedAt, kept }) => {
      const { reloaded } = change(gridOf(...rows, cellOf(4, uuid(103), NEW, { openedAt })), cell, now);
      expect(reloaded?.cells.filter(({ session }) => session === NEW).map(({ id }) => id)).toEqual([kept]);
      expect(reloaded?.cells).toHaveLength(2);
    });
  });

  it("keeps the stored cell of another cell here that has the session answered", () => {
    const twin = cellOf(4, uuid(103), NEW, { openedAt: 5 });
    const raw = JSON.stringify(gridOf(MINE, twin));
    const now = { ...MINE, session: NEW, openedAt: 6 };
    const answer = changeStoredCell(raw, memoryOf(gridOf(MINE, twin)), { cell: MINE, now, zoomed: null, others: [twin] });
    expect(parseGridState(answer?.text ?? "")?.cells.map(({ id }) => id)).toEqual([MINE.id, twin.id]);
  });

  // Another tab closed both cells here for a session; one of them is then dropped by the server's word.
  it("still knows the other was closed there", () => {
    const [twin, late] = [cellOf(4, uuid(103), S), { ...MINE, session: NEW, openedAt: 6 }];
    [null, late].forEach((now) => {
      const answer = changeStoredCell(JSON.stringify(gridOf(REST)), memoryOf(gridOf(MINE, twin, REST)), {
        cell: MINE,
        now,
        zoomed: null,
        others: [twin, REST],
      });
      if (!answer) throw new Error("nothing stored");
      const mine = gridOf(...(now === null ? [] : [now]), twin, REST);
      const written = planWrite(mine, parseGridState(answer.text), answer.memory).layout;
      expect(written.cells.map(({ session }) => session)).not.toContain(S);
    });
  });

  // Two cells for a session that no opening tells apart: only their ids do, as long as this tab knows both.
  describe("two cells for a session with no opening", () => {
    const [first, second] = [cellOf(3, uuid(130), S, { cwd: "/first" }), cellOf(4, uuid(131), S, { cwd: "/second" })];
    const both = gridOf(first, second, REST);
    const after = (stored: GridState, now: Cell | null, others: Cell[], held = memoryOf(both)) =>
      JSON.parse(changeStoredCell(JSON.stringify(stored), held, { cell: second, now, zoomed: null, others })?.text ?? "null").cells;
    const late = { ...second, cwd: "/late" };

    it("changes the second, not the one before it", () => {
      expect(after(both, null, [REST])).toEqual([first, REST]);
      expect(after(both, late, [REST])).toEqual([first, late, REST]);
    });

    it("prefers its own id to one this tab has not had", () => {
      const theirs = { ...first, id: uuid(160) };
      expect(after(gridOf(theirs, second, REST), null, [REST])).toEqual([theirs, REST]);
    });

    // The first closed here and the second in another tab, which leaves only the first stored.
    it.each([{ others: [first, REST] }, { others: [REST] }])("leaves the first when the second is gone from storage: $others", ({ others }) => {
      const closed = planWrite(gridOf(...others.concat(second)), both, memoryOf(both)).memoryIfStored;
      [null, late].forEach((now) => expect(after(gridOf(first, REST), now, others, closed)).toEqual([first, REST]));
    });

    it("does not enlarge the first for the second", () => {
      const raw = JSON.stringify({ ...gridOf(first, REST), expanded: REST.uid });
      const answer = changeStoredCell(raw, memoryOf(both), { cell: REST, now: null, zoomed: second, others: [second] });
      expect(JSON.parse(answer?.text ?? "null").expanded).toBeNull();
    });
  });

  // The stored cell of a session is replaced by the one answered here, or the other way round.
  it.each([
    { enlarged: "the stored one, opened before", uid: 4, openedAt: 5 },
    { enlarged: "this one, opened before", uid: MINE.uid, openedAt: 7 },
  ])("keeps the session enlarged when $enlarged was", ({ uid, openedAt }) => {
    const now = { ...MINE, session: NEW, openedAt: 6 };
    const { reloaded } = change({ ...gridOf(MINE, REST, cellOf(4, uuid(103), NEW, { openedAt })), expanded: uid }, MINE, now);
    expect(reloaded?.cells.find((cell) => cell.uid === reloaded.expanded)?.session).toBe(NEW);
  });

  it("enlarges the cell added for the enlarged one, and no cell added later", () => {
    const waiting = { ...MINE, session: null };
    const stored = { ...gridOf(REST, cellOf(4, uuid(103), NEW, { openedAt: 5 })), expanded: 4 };
    const first = changeStoredCell(JSON.stringify(stored), memory, {
      cell: waiting,
      now: { ...waiting, session: NEW, openedAt: 6 },
      zoomed: null,
      others: [REST],
    });
    const next = cellOf(6, uuid(140), null);
    const last = changeStoredCell(first?.text ?? "", first?.memory ?? memory, {
      cell: next,
      now: { ...next, session: uuid(20), openedAt: 7 },
      zoomed: null,
      others: [REST],
    });
    [first, last].forEach((answer) => {
      const reloaded = parseGridState(answer?.text ?? "");
      expect(reloaded?.cells.find(({ uid }) => uid === reloaded.expanded)?.session).toBe(NEW);
    });
  });

  it("adds a cell gone from storage with all it had", () => {
    const now: Cell = { ...MINE, session: NEW, cwd: "/shell", parked: true, openedAt: 6 };
    const { reloaded } = change(gridOf(REST), { ...MINE, cwd: "/shell", parked: true }, now);
    expect(reloaded?.cells.find(({ session }) => session === NEW)).toMatchObject({ id: MINE.id, cwd: "/shell", parked: true, openedAt: 6 });
  });

  // Reopened in place by another tab: the same cell, by id, opened later.
  it.each([{ now: null }, { now: { ...MINE, openedAt: 1, cwd: "/late" } }])("leaves its own row once opened later elsewhere: $now", ({ now }) => {
    const stored = gridOf({ ...MINE, openedAt: 5 }, REST);
    expect(change(stored, { ...MINE, openedAt: 1 }, now).layout).toEqual(stored);
  });

  it("still knows the other was closed there once a save has seen it", () => {
    const twin = cellOf(4, uuid(103), S);
    const seen = planWrite(gridOf(MINE, twin, REST), gridOf(REST), memoryOf(gridOf(MINE, twin, REST))).memoryIfStored;
    const answer = changeStoredCell(JSON.stringify(gridOf(REST)), seen, { cell: MINE, now: null, zoomed: null, others: [twin, REST] });
    if (!answer) throw new Error("nothing stored");
    expect(planWrite(gridOf(twin, REST), gridOf(REST), answer.memory).layout.cells.map(({ session }) => session)).toEqual([T]);
  });

  it("leaves the cells waiting for a session when this one loses its own", () => {
    const waiting = cellOf(3, uuid(150), null);
    const { layout } = change(gridOf(MINE, waiting, REST), MINE, { ...MINE, session: null });
    expect(layout).toEqual(gridOf({ ...MINE, session: null }, waiting, REST));
  });

  it("leaves a cell another host has for a session of the same id", () => {
    const far = cellOf(3, uuid(103), NEW, { remoteHost: "far" });
    const { layout } = change(gridOf(MINE, far, REST), MINE, { ...MINE, session: NEW });
    expect(layout).toEqual(gridOf({ ...MINE, session: NEW }, far, REST));
  });

  it("changes the very cell when two stored ones hold its session", () => {
    const older = cellOf(4, uuid(103), S);
    const [first, second] = [
      { ...older, openedAt: 1 },
      { ...MINE, openedAt: 5 },
    ];
    expect(change(gridOf(first, second, REST), second, null).layout).toEqual(gridOf(first, REST));
  });

  it("leaves the cell when another tab has started it on another session, or it is another host's", () => {
    [cellOf(0, MINE.id, NEW), cellOf(0, MINE.id, S, { remoteHost: "far" })].forEach((other) => {
      expect(change(gridOf(other, REST), MINE, null).layout).toEqual(gridOf(other, REST));
    });
  });

  // A page turned while the agent was being set up: the first answer finds the cell off screen, and stored without a session.
  it("keeps the first session of a cell stored while it waited for one", () => {
    const waiting = cellOf(2, uuid(104), null, { agent: "codex", remoteHost: "far" });
    const { reloaded, memory: after } = change(gridOf(MINE, REST, waiting), waiting, { ...waiting, session: NEW });
    expect(reloaded?.cells[2]).toMatchObject({ id: waiting.id, session: NEW, agent: "codex", remoteHost: "far" });
    expect([...after.lastStored]).toEqual([...after.mineBefore]);
    expect(after.mineBefore.size).toBe(3);
  });

  it("stores where the session runs only when the answer changed that, and nothing else it did not", () => {
    const moved: Cell = { ...MINE, cwd: "/other tab", parked: true };
    expect(change(gridOf(moved, REST), MINE, { ...MINE, session: NEW }).layout).toEqual(gridOf({ ...moved, session: NEW }, REST));
    expect(change(gridOf(moved, REST), MINE, { ...MINE, cwd: "/there" }).layout).toEqual(gridOf({ ...moved, cwd: "/there" }, REST));
  });

  it("puts back a waiting cell another tab's save left out, under a number no stored cell has", () => {
    const waiting = cellOf(1, uuid(104), null, { launcher: { shell: true, label: "Shell" } });
    const { layout, reloaded, memory: after } = change(gridOf(MINE, REST), waiting, { ...waiting, session: NEW });
    expect([after.mineBefore.has(NEW), after.lastStored.has(NEW)]).toEqual([true, true]);
    expect(layout).toEqual(gridOf(MINE, REST, { ...waiting, uid: 2, session: NEW }));
    expect(reloaded?.cells[2]?.launcher).toEqual(waiting.launcher);
  });

  it("knows a cell by its session in a layout from before cells had ids", () => {
    const old = { ...gridOf(), cells: [{ uid: 0, session: S, cwd: "/w" }, REST] };
    expect(change(old, MINE, null).layout).toEqual(gridOf(REST));
    const both = { ...old, expanded: 0, cells: [old.cells[0], { uid: 1, session: T, cwd: "/w" }] };
    expect(change(both, MINE, null, REST).layout).toMatchObject({ expanded: 1 });
    const waiting = cellOf(3, uuid(104), null);
    const idle = { uid: 0, session: null, cwd: "/other" };
    expect(change({ ...old, cells: [idle] }, waiting, { ...waiting, session: NEW }).layout).toMatchObject({ cells: [idle, { id: waiting.id, session: NEW }] });
  });

  it("enlarges the neighbour in the layout only when the cell dropped was the enlarged one there", () => {
    const three = { ...gridOf(MINE, REST, THEIRS), expanded: 0 };
    expect(change(three, MINE, null, REST).layout).toMatchObject({ expanded: 1 });
    expect(change(three, MINE, null, cellOf(5, uuid(999), NEW)).layout).toMatchObject({ expanded: null });
    expect(change(three, MINE, null).layout).toMatchObject({ expanded: null });
    expect(change({ ...three, expanded: 4 }, MINE, null, REST).layout).toMatchObject({ expanded: 4 });
  });

  it.each([null, "", "{", "[]", '{"cells":1}'])("answers nothing over what is no layout: %j", (raw) => {
    expect(changeStoredCell(raw, memory, { cell: MINE, now: null, zoomed: null, others: [REST] })).toBeNull();
  });

  it("keeps what it cannot read as it was", () => {
    const stored = { ...gridOf(MINE, REST), later: { x: 1 }, cells: [7, null, { ...MINE, later: 2 }, { session: "?" }] };
    expect(change(stored, MINE, { ...MINE, session: NEW }).layout).toEqual({
      ...stored,
      cells: [7, null, { ...MINE, later: 2, session: NEW }, { session: "?" }],
    });
  });

  // Two tabs that each added a cell can store one more than the reader takes.
  it("keeps the cells past the reader's cap, and does not count one there as stored", () => {
    const full = Array.from({ length: MAX_TERMINALS + 1 }, (_, i) => cellOf(i, uuid(1000 + i), uuid(2000 + i)));
    const [last, dropped] = [full[MAX_TERMINALS], full[70]];
    if (!last || !dropped) throw new Error("no cells");
    expect(change(gridOf(...full), dropped, null).reloaded?.cells.map(({ session }) => session)).toEqual(
      full.filter((cell) => cell !== dropped).map(({ session }) => session),
    );
    const { memory: after } = change(gridOf(...full), last, { ...last, session: NEW });
    expect([after.mineBefore.has(NEW), after.lastStored.has(NEW)]).toEqual([true, false]);
  });
});

// With no other tab, the one-cell change must leave what a save of the whole grid would.
describe("changeStoredCell beside a save of the whole grid", () => {
  const gridFrom = (random: SeededRandom): GridState => {
    const cells = Array.from({ length: 1 + random.below(12) }, (_, i) => {
      const host = random.below(4) === 0 ? { remoteHost: "far" } : {};
      return cellOf(i * 2, uuid(100 + i), random.below(4) === 0 ? null : uuid(200 + i), { ...host, ...(random.below(3) === 0 ? { parked: true } : {}) });
    });
    const expanded = random.below(2) === 0 ? random.pick(cells).uid : null;
    return { cells, expanded, page: 0, nextUid: 99, sortMode: "manual" };
  };
  // The launch cell a grid with nothing running gets is made new at every read.
  const reloaded = (text: string | null) => {
    const state = parseGridState(text);
    return state && { ...state, cells: state.cells.map((cell) => (cell.session === null ? { ...cell, id: "" } : cell)) };
  };
  const SEED = 4216;

  it(`reloads to the same grid, for generated grids (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: 2000 }).forEach(() => {
      const grid = gridFrom(random);
      const cell = random.pick(grid.cells);
      const order = grid.cells.map(({ uid }) => uid);
      const now = cell.session === null || random.below(2) === 0 ? { ...cell, session: NEW, openedAt: 7 } : null;
      const after = now ? setSession(grid, cell.uid, NEW, 7) : closeCell(grid, cell.uid, order);
      const zoomed = after.cells.find(({ uid }) => uid === after.expanded) ?? null;
      const raw = JSON.stringify(grid);
      const one = changeStoredCell(raw, memoryOf(grid), { cell, now, zoomed, others: after.cells.filter(({ uid }) => uid !== cell.uid) });
      const whole = planWrite(after, parseGridState(raw), memoryOf(grid));
      expect(reloaded(one?.text ?? null), raw).toEqual(reloaded(JSON.stringify(whole.layout)));
      expect(new Set(one?.memory.mineBefore), raw).toEqual(new Set(whole.memoryIfStored.mineBefore));
      expect(new Set(one?.memory.lastStored), raw).toEqual(new Set(whole.memoryIfStored.lastStored));
    });
  });

  // Another tab has closed some of the same cells. What this tab's next save of the whole grid leaves must not depend on
  // which way the change before it was stored, whether or not a save had already seen those closes.
  it(`is followed by the same save, after closes in another tab (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: 2000 }).forEach(() => {
      const grid = gridFrom(random);
      const left = JSON.stringify({ ...grid, cells: grid.cells.filter(() => random.below(3) > 0) });
      const seen = random.below(2) === 0 ? planWrite(grid, parseGridState(left), memoryOf(grid)) : null;
      const [raw, before] = seen ? [JSON.stringify(seen.layout), seen.memoryIfStored] : [left, memoryOf(grid)];
      const cell = random.pick(grid.cells.filter(({ session }) => session !== null).concat(cellOf(40, uuid(140), uuid(240))));
      const now = random.pick([null, { ...cell, session: NEW }, { ...cell, cwd: "/there" }]);
      const inItsPlace = now ? [now] : [];
      const changed = grid.cells.flatMap((other) => (other.uid === cell.uid ? inItsPlace : [other]));
      const after = { ...grid, cells: changed };
      const one = changeStoredCell(raw, before, { cell, now, zoomed: null, others: changed.filter(({ uid }) => uid !== cell.uid) });
      const whole = planWrite(after, parseGridState(raw), before);
      const reopened = now === null && random.below(2) === 0 ? { ...after, cells: [...changed, cellOf(60, uuid(160), cell.session)] } : after;
      const last = (text: string, memoryThen: SaveMemory) =>
        planWrite(reopened, parseGridState(text), memoryThen).layout.cells.map(({ session, cwd }) => [session, cwd]);
      if (!one) throw new Error("nothing stored");
      expect(last(one.text, one.memory), JSON.stringify({ raw, cell, now })).toEqual(last(JSON.stringify(whole.layout), whole.memoryIfStored));
    });
  });
});
