// What a tab writes when it saves the grid, given what another tab may have stored since (#4091).
// Every tab writes its whole layout, so writing only this tab's cells would put a stale copy over a
// newer one. The other tab's cells are carried into the write, never into this tab's grid: a session
// is held by one tab at a time, and showing it here would take it away from the tab that opened it.
//
// Everything is decided by SESSION, and by when it was opened where both tabs have a cell for it
// (cellOpening.ts). A cell keeps its id when it is started again on a new session, and a closed
// conversation reopens under a new id with its old session, so an id says neither. A
// session is named with its host (`activityKeyOf`): a remote terminal whose id equals a local one's
// is another conversation.
import { newCellId } from "./cellIds";
import { latestOpenings, openedSince, type Openings, withCells } from "./cellOpening";
import { pageCount, parseGridState, type Cell, type GridState } from "./gridTabs";
import { activityKeyOf } from "./remoteCell";

/** What a tab remembers between its saves. */
export interface SaveMemory {
  /** The sessions storage held when this tab last read it or wrote to it. One missing now that this
   *  tab showed at its last save while storage held it was closed by another tab. */
  lastStored: ReadonlySet<string>;
  /** The sessions this tab's grid held at its last save. */
  mineBefore: ReadonlySet<string>;
  /** Sessions this tab still shows that another tab closed, until storage holds them again. */
  closedElsewhere: ReadonlySet<string>;
  /** When the cells of `mineBefore` were opened, and those this tab closed since storage last took a write. A later opening in storage is another tab's. */
  openings: Openings;
  /** Every cell this tab has had for a session (`cellOfSession`): a stored one of these is that cell and no other. */
  cellsHad: ReadonlySet<string>;
}

/** What to write, and what to remember once the write has landed or been refused. */
export interface PlannedWrite {
  layout: GridState;
  memoryIfStored: SaveMemory;
  memoryIfRefused: SaveMemory;
}

const sessionsIn = (state: GridState | null): Set<string> =>
  new Set(
    (state?.cells ?? []).flatMap((cell) => {
      const key = activityKeyOf(cell);
      return key === null ? [] : [key];
    }),
  );

/** The memory of a tab whose grid and storage both hold `state`, as on load. */
export function memoryOf(state: GridState): SaveMemory {
  const sessions = sessionsIn(state);
  return {
    lastStored: sessions,
    mineBefore: sessions,
    closedElsewhere: new Set(),
    openings: latestOpenings(new Map(), state.cells),
    cellsHad: withCells(new Set(), state.cells),
  };
}

/** Sessions this tab shows that another tab closed: missing from storage now, and either shown here
 *  and held there at the last save, or already known to be closed elsewhere. A session this tab has
 *  only carried is not its own: opening it here afterwards is a new cell, not one closed elsewhere. Nor is one it opened
 *  again itself since its last save. */
function closedElsewhereNow(mine: GridState, storedNow: Set<string>, memory: SaveMemory): Set<string> {
  const here = sessionsIn(mine);
  const openedHere = openedSince(mine.cells, memory.openings);
  const missing = [...here].filter((s) => !storedNow.has(s));
  const wasShownAndStored = (s: string): boolean => memory.mineBefore.has(s) && memory.lastStored.has(s);
  return new Set(missing.filter((s) => !openedHere.has(s) && (wasShownAndStored(s) || memory.closedElsewhere.has(s))));
}

/** `cells` with those another tab opened again since as they are stored, then the cells it opened that are not here. The
 *  first keep their uid and place. Each is under its stored id unless another cell has that one. */
function withTheirs(cells: Cell[], theirs: ReadonlyMap<string, Cell>, nextUid: number, makeId: () => string): { kept: Cell[]; others: Cell[] } {
  const theirsFor = (cell: Cell): Cell | undefined => theirs.get(activityKeyOf(cell) ?? "");
  const ids = new Set(cells.filter((cell) => !theirsFor(cell)).map((cell) => cell.id));
  const taken = (cell: Cell, uid: number): Cell => {
    const id = ids.has(cell.id) ? makeId() : cell.id;
    ids.add(id);
    return { ...cell, uid, id };
  };
  const once = cells.filter((cell, i) => !theirsFor(cell) || cells.findIndex((other) => activityKeyOf(other) === activityKeyOf(cell)) === i);
  const kept = once.map((cell) => {
    const stored = theirsFor(cell);
    return stored ? taken(stored, cell.uid) : cell;
  });
  const here = new Set(cells.map(activityKeyOf));
  const others = [...theirs].filter(([key]) => !here.has(key)).map(([, cell], i) => taken(cell, nextUid + i));
  return { kept, others };
}

/** The stored cells before `cell`, nearest first. */
function storedBefore(stored: GridState, cell: Cell): Cell[] {
  const at = stored.cells.findIndex((prior) => activityKeyOf(prior) === activityKeyOf(cell));
  return stored.cells.slice(0, at).reverse();
}

/** `cells` with each of `others` after the stored cell it followed, or at the end. */
function placed(cells: Cell[], others: Cell[], stored: GridState): Cell[] {
  const out = [...cells];
  others.forEach((cell) => {
    const anchor = storedBefore(stored, cell)
      .map((prior) => out.findIndex((here) => activityKeyOf(here) === activityKeyOf(prior)))
      .find((at) => at >= 0);
    out.splice(anchor === undefined ? out.length : anchor + 1, 0, cell);
  });
  return out;
}

function merged(mine: GridState, kept: Cell[], others: Cell[], stored: GridState): GridState {
  if (kept.length === mine.cells.length && kept.every((cell, i) => cell === mine.cells[i]) && others.length === 0) return mine;
  const cells = placed(kept, others, stored);
  const expanded = cells.some((cell) => cell.uid === mine.expanded) ? mine.expanded : null;
  const page = Math.min(mine.page, pageCount(cells.length) - 1);
  return { ...mine, cells, expanded, page, nextUid: mine.nextUid + others.length };
}

/** The layout to write for `mine`, this tab's grid, over `stored`, what storage holds now (as
 *  `parseGridState` reads it, or null). This tab's own cells, order and view win; cells another tab
 *  opened, opened again or closed since are kept that way. `lastStored` comes from the write read back, so a cell
 *  the reader's cap leaves out is not later taken for one another tab closed. */
export function planWrite(mine: GridState, stored: GridState | null, memory: SaveMemory, makeId: () => string = newCellId): PlannedWrite {
  const here = sessionsIn(mine);
  const storedNow = sessionsIn(stored);
  const closedElsewhere = stored === null ? new Set<string>() : closedElsewhereNow(mine, storedNow, memory);
  const stillHere = mine.cells.filter((cell) => {
    const key = activityKeyOf(cell);
    return key === null || !closedElsewhere.has(key);
  });
  const openings = latestOpenings(memory.openings, mine.cells);
  const cellsHad = withCells(memory.cellsHad, mine.cells);
  const { kept, others } = withTheirs(stillHere, openedSince(stored?.cells ?? [], openings), mine.nextUid, makeId);
  const layout = stored === null ? mine : merged(mine, kept, others, stored);
  const readBack = sessionsIn(parseGridState(JSON.stringify(layout)));
  return {
    layout,
    memoryIfStored: { lastStored: readBack, mineBefore: here, closedElsewhere, openings: latestOpenings(new Map(), mine.cells), cellsHad },
    memoryIfRefused: { lastStored: stored === null ? memory.lastStored : storedNow, mineBefore: here, closedElsewhere, openings, cellsHad },
  };
}

/** `memory` once another tab has stored `stored` while this tab's save of `mine` stays refused. The
 *  sessions both hold were stored, so their leaving storage later is a close elsewhere, not news. */
export function withStoredElsewhere(memory: SaveMemory, mine: GridState, stored: GridState | null): SaveMemory {
  const storedNow = sessionsIn(stored);
  const both = [...sessionsIn(mine)].filter((s) => storedNow.has(s));
  return { ...memory, lastStored: new Set([...memory.lastStored, ...both]) };
}
