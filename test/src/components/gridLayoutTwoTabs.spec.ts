// Two tabs over one stored layout, in a generated order of operations (#4220): each session is stored exactly when the
// tab that opened it last, or one that has loaded that opening since, has not closed it.
import { describe, expect, it } from "vitest";
import { memoryOf, planWrite, type SaveMemory } from "../../../src/components/gridLayoutToWrite";
import { changeStoredCell } from "../../../src/components/storedCellChange";
import {
  closeCell,
  insertCellAfter,
  moveCell,
  parseGridState,
  setCellParked,
  setCwd,
  setSession,
  type Cell,
  type GridState,
} from "../../../src/components/gridTabs";
import { seededRandom, type SeededRandom } from "../../helpers/seededRandom";

const SEED = 4220;
const RUNS = 400;
const STEPS = 30;
const SESSIONS = [1, 2, 3, 4].map((n) => `11111111-1111-4111-8111-00000000000${n}`);
const AT_THE_END = -1;

interface Tab {
  state: GridState;
  memory: SaveMemory;
}
/** What must be stored for a session: `openedBy` is null once both tabs know the opening, and then either may change it. */
interface Expected {
  openedBy: Tab | null;
  /** Told by the server: the stored cell keeps what another tab changed of it until this tab saves its whole grid. */
  isPatched?: boolean;
}

const read = (text: string): GridState => {
  const state = parseGridState(text);
  if (!state) throw new Error("the stored layout did not parse");
  return state;
};
const holding = (state: GridState, session: string): Cell | undefined => state.cells.find((cell) => cell.session === session);
const fieldsOf = (cell: Cell | undefined) => cell && { cwd: cell.cwd, parked: cell.parked ?? false };

/** As written: reading the layout gives a repeated id another one. */
const rawIdsIn = (text: string): string[] => [...text.matchAll(/"id":"([^"]+)"/g)].map((match) => match[1] ?? "");

class TwoTabs {
  text: string;
  clock = 1;
  readonly tabs: [Tab, Tab];
  readonly expected = new Map<string, Expected>();
  readonly log: string[] = [];
  readonly sessions = [...SESSIONS];
  readonly contestedIds = new Set<string>();

  /** `withIds` false: a layout from before cells had ids, which each tab reads with ids of its own. */
  constructor(withIds: boolean) {
    const shared = SESSIONS.slice(0, 3).map((session, uid) => ({
      uid,
      session,
      cwd: "/w",
      ...(withIds ? { id: `00000000-0000-4000-8000-00000000000${uid}` } : {}),
    }));
    this.text = JSON.stringify({ cells: shared, expanded: null, page: 0, nextUid: 3, sortMode: "manual" });
    this.tabs = [this.loaded(), this.loaded()];
    shared.forEach(({ session }) => this.expected.set(session, { openedBy: null }));
  }

  private loaded(): Tab {
    const state = read(this.text);
    return { state, memory: memoryOf(state) };
  }

  save(tab: Tab): void {
    const plan = planWrite(tab.state, read(this.text), tab.memory);
    this.text = JSON.stringify(plan.layout);
    tab.memory = plan.memoryIfStored;
    this.expected.forEach((expected) => {
      if (expected.openedBy === tab) expected.isPatched = false;
    });
  }

  open(tab: Tab, session: string): void {
    this.clock += 1;
    tab.state = insertCellAfter(tab.state, AT_THE_END, { session, cwd: `/opened-${this.clock}`, openedAt: this.clock });
    this.expected.set(session, { openedBy: tab });
    this.save(tab);
  }

  close(tab: Tab, cell: Cell, toldByServer: boolean): void {
    const openedBy = this.expected.get(cell.session ?? "")?.openedBy;
    if (openedBy === null || openedBy === tab) this.expected.delete(cell.session ?? "");
    tab.state = closeCell(tab.state, cell.uid);
    if (toldByServer) this.storeOne(tab, cell, null);
    else this.save(tab);
  }

  /** Its shell was started again while its page was not on screen: the server's answer changes that cell alone. */
  relaunch(tab: Tab, cell: Cell): void {
    this.clock += 1;
    const session = `22222222-2222-4222-8222-${String(this.clock).padStart(12, "0")}`;
    const openedBy = this.expected.get(cell.session ?? "")?.openedBy;
    const isPatched = openedBy === null || openedBy === tab;
    if (isPatched) this.expected.delete(cell.session ?? "");
    this.expected.set(session, { openedBy: tab, isPatched });
    this.sessions.push(session);
    tab.state = setSession(tab.state, cell.uid, session, this.clock);
    this.storeOne(tab, cell, holding(tab.state, session) ?? null);
  }

  private storeOne(tab: Tab, cell: Cell, now: Cell | null): void {
    const change = changeStoredCell(this.text, tab.memory, { cell, now, zoomed: null, others: tab.state.cells.filter(({ uid }) => uid !== cell.uid) });
    if (!change) throw new Error("nothing stored");
    this.text = change.text;
    tab.memory = change.memory;
  }

  change(tab: Tab, cell: Cell, random: SeededRandom): void {
    const changes = [setCellParked(tab.state, cell.uid, !cell.parked), setCwd(tab.state, cell.uid, `/moved-${this.clock}`), moveCell(tab.state, cell.uid, 1)];
    tab.state = random.pick(changes);
    this.save(tab);
  }

  reload(tab: Tab): void {
    Object.assign(tab, this.loaded());
    this.expected.forEach((expected) => {
      if (expected.openedBy !== tab) expected.openedBy = null;
    });
  }

  step(random: SeededRandom): void {
    const at = random.below(2);
    const tab = this.tabs[at === 0 ? 0 : 1];
    const session = random.pick(this.sessions);
    const cell = holding(tab.state, session);
    const kind = random.below(12);
    this.log.push(`${at}:${kind}:${session.slice(-2)}`);
    if (kind === 0) this.reload(tab);
    else if (!cell) this.open(tab, session);
    else if (kind < 5) this.close(tab, cell, kind < 3);
    else if (kind < 7) this.relaunch(tab, cell);
    else this.change(tab, cell, random);
  }

  /** Both tabs can start one cell on a session each. Only one of the two is then stored under its id. */
  private noteContestedIds(): void {
    const [mine, others] = this.tabs.map(({ state }) => state.cells);
    mine?.forEach(({ id, session }) => {
      if (others?.some((other) => other.id === id && other.session !== session)) this.contestedIds.add(id);
    });
  }

  check(): void {
    this.noteContestedIds();
    const ids = rawIdsIn(this.text);
    expect(new Set(ids).size, this.log.join(" ")).toBe(ids.length);
    const stored = read(this.text);
    const sessions = stored.cells.flatMap(({ session }) => (session === null ? [] : [session]));
    const where = this.log.join(" ");
    expect([...sessions].sort(), where).toEqual([...this.expected.keys()].sort());
    this.expected.forEach(({ openedBy, isPatched }, session) => {
      const [there, own] = [holding(stored, session), openedBy ? holding(openedBy.state, session) : undefined];
      if (!own) return;
      expect(there?.openedAt, where).toBe(own.openedAt);
      if (isPatched) return;
      expect(fieldsOf(there), where).toEqual(fieldsOf(own));
      if (!this.contestedIds.has(own.id)) expect(there?.id, where).toBe(own.id);
    });
  }
}

describe("two tabs over one stored layout", () => {
  it.each([true, false])(`stores each session as the tab that opened it last left it (seed ${SEED}, cells stored with ids: %s)`, (withIds) => {
    const random = seededRandom(SEED);
    Array.from({ length: RUNS }).forEach(() => {
      const world = new TwoTabs(withIds);
      Array.from({ length: STEPS }).forEach(() => {
        world.step(random);
        world.check();
      });
    });
  });
});
