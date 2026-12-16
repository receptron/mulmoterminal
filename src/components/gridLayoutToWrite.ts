// What a tab writes when it saves the grid, given what another tab may have stored since (#4091).
// Every tab writes its whole layout, so writing only this tab's cells would put a stale copy over a
// newer one. The other tab's cells are carried into the write, never into this tab's grid: a session
// is held by one tab at a time, and showing it here would take it away from the tab that opened it.
//
// Everything is decided by SESSION. A cell keeps its id when it is started again on a new session,
// and a closed conversation reopens under a new id with its old session, so an id alone says neither.
// A cell this tab closed holds back only the stored cell with its id: one another tab reopened since
// has a new id, and a close shown here late (a cell on another page) must not take that away.
import { newCellId } from "./cellIds";
import { pageCount, parseGridState, type Cell, type GridState } from "./gridTabs";

/** What a tab remembers between its saves. */
export interface SaveMemory {
  /** The sessions storage held when this tab last read it or wrote to it. One missing now that this
   *  tab showed at its last save while storage held it was closed by another tab. */
  lastStored: ReadonlySet<string>;
  /** The sessions this tab's grid held at its last save, each with the id of its cell. */
  mineBefore: ReadonlyMap<string, string>;
  /** Sessions this tab closed whose removal has not reached storage yet (a refused write), each with
   *  the id of the cell closed. */
  closedHere: ReadonlyMap<string, string>;
  /** Sessions this tab still shows that another tab closed, until storage holds them again. */
  closedElsewhere: ReadonlySet<string>;
}

/** What to write, and what to remember once the write has landed or been refused. */
export interface PlannedWrite {
  layout: GridState;
  memoryIfStored: SaveMemory;
  memoryIfRefused: SaveMemory;
}

const sessionsIn = (state: GridState | null): Set<string> => new Set((state?.cells ?? []).flatMap((cell) => (cell.session === null ? [] : [cell.session])));
const cellIdsBySession = (state: GridState): Map<string, string> =>
  new Map(state.cells.flatMap((cell): Array<[string, string]> => (cell.session === null ? [] : [[cell.session, cell.id]])));

/** The memory of a tab whose grid and storage both hold `state`, as on load. */
export function memoryOf(state: GridState): SaveMemory {
  return { lastStored: sessionsIn(state), mineBefore: cellIdsBySession(state), closedHere: new Map(), closedElsewhere: new Set() };
}

/** Sessions this tab shows that another tab closed: missing from storage now, and either shown here
 *  and held there at the last save, or already known to be closed elsewhere. A session this tab has
 *  only carried is not its own: opening it here afterwards is a new cell, not one closed elsewhere. */
function closedElsewhereNow(here: Set<string>, storedNow: Set<string>, memory: SaveMemory): Set<string> {
  const missing = [...here].filter((s) => !storedNow.has(s));
  const wasShownAndStored = (s: string): boolean => memory.mineBefore.has(s) && memory.lastStored.has(s);
  return new Set(missing.filter((s) => wasShownAndStored(s) || memory.closedElsewhere.has(s)));
}

/** The stored cells another tab opened: on a session this tab does not show, and not the cell this tab
 *  has just closed, one cell per session, each under an id no cell here has. */
function openedElsewhere(mine: GridState, stored: GridState, closedHere: ReadonlyMap<string, string>, makeId: () => string): Cell[] {
  const here = sessionsIn(mine);
  const ids = new Set(mine.cells.map((cell) => cell.id));
  const carried = (cell: Cell): cell is Cell & { session: string } =>
    cell.session !== null && !here.has(cell.session) && closedHere.get(cell.session) !== cell.id;
  const taken = stored.cells.filter(carried);
  const once = taken.filter((cell, i) => taken.findIndex((other) => other.session === cell.session) === i);
  return once.map((cell, i) => ({ ...cell, uid: mine.nextUid + i, id: ids.has(cell.id) ? makeId() : cell.id }));
}

/** The stored cells before `cell`, nearest first. */
function storedBefore(stored: GridState, cell: Cell): Cell[] {
  const at = stored.cells.findIndex((prior) => prior.session === cell.session);
  return stored.cells.slice(0, at).reverse();
}

/** `cells` with each of `others` after the stored cell it followed, or at the end. */
function placed(cells: Cell[], others: Cell[], stored: GridState): Cell[] {
  const out = [...cells];
  others.forEach((cell) => {
    const anchor = storedBefore(stored, cell)
      .map((prior) => out.findIndex((here) => here.session === prior.session))
      .find((at) => at >= 0);
    out.splice(anchor === undefined ? out.length : anchor + 1, 0, cell);
  });
  return out;
}

function merged(mine: GridState, kept: Cell[], others: Cell[], stored: GridState): GridState {
  if (kept.length === mine.cells.length && others.length === 0) return mine;
  const cells = placed(kept, others, stored);
  const expanded = cells.some((cell) => cell.uid === mine.expanded) ? mine.expanded : null;
  const page = Math.min(mine.page, pageCount(cells.length) - 1);
  return { ...mine, cells, expanded, page, nextUid: mine.nextUid + others.length };
}

/** The layout to write for `mine`, this tab's grid, over `stored`, what storage holds now (as
 *  `parseGridState` reads it, or null). This tab's own cells, order and view win; cells another tab
 *  opened or closed since are kept that way. `lastStored` comes from the write read back, so a cell
 *  the reader's cap leaves out is not later taken for one another tab closed. */
export function planWrite(mine: GridState, stored: GridState | null, memory: SaveMemory, makeId: () => string = newCellId): PlannedWrite {
  const here = sessionsIn(mine);
  const closedHere = new Map([...memory.closedHere, ...[...memory.mineBefore].filter(([s]) => !here.has(s))]);
  const storedNow = sessionsIn(stored);
  const closedElsewhere = stored === null ? new Set<string>() : closedElsewhereNow(here, storedNow, memory);
  const kept = mine.cells.filter((cell) => cell.session === null || !closedElsewhere.has(cell.session));
  const others = stored === null ? [] : openedElsewhere(mine, stored, closedHere, makeId);
  const layout = stored === null ? mine : merged(mine, kept, others, stored);
  const readBack = sessionsIn(parseGridState(JSON.stringify(layout)));
  return {
    layout,
    memoryIfStored: { lastStored: readBack, mineBefore: cellIdsBySession(mine), closedHere: new Map(), closedElsewhere },
    memoryIfRefused: { lastStored: stored === null ? memory.lastStored : storedNow, mineBefore: cellIdsBySession(mine), closedHere, closedElsewhere },
  };
}

/** `memory` once another tab has stored `stored` while this tab's save of `mine` stays refused. The
 *  sessions both hold were stored, so their leaving storage later is a close elsewhere, not news. */
export function withStoredElsewhere(memory: SaveMemory, mine: GridState, stored: GridState | null): SaveMemory {
  const storedNow = sessionsIn(stored);
  const both = [...sessionsIn(mine)].filter((s) => storedNow.has(s));
  return { ...memory, lastStored: new Set([...memory.lastStored, ...both]) };
}
