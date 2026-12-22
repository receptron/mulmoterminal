// One cell changed in the stored layout, and nothing else of it (#4216). For what the server says of a cell nobody is
// using here: a save of this tab's whole grid would put its own old copy over what another tab has changed since.
//
// The stored TEXT is edited, not what parseGridState makes of it: that leaves out a cell still waiting for its session and
// any past the cap, and writing its answer back would delete them.
import { isRecord } from "../../common/isRecord";
import { isRemoteHostId } from "../../common/remoteHosts";
import { isUnknownArray } from "../../common/isUnknownArray";
import { isUuid, newCellId } from "./cellIds";
import { cellOfSession, latestOpenings, openingOf, withCells } from "./cellOpening";
import type { SaveMemory } from "./gridLayoutToWrite";
import { parseGridState, type Cell } from "./gridTabs";
import { activityKeyOf } from "./remoteCell";

type Stored = Record<string, unknown>;
interface StoredLayout extends Stored {
  cells: unknown[];
}

/** One change: `cell` as this tab had it, `now` as it is (null when it has gone), the cell enlarged since, and this tab's other cells. */
export interface CellChange {
  cell: Cell;
  now: Cell | null;
  zoomed: Cell | null;
  others: readonly Cell[];
}

function layoutIn(raw: string | null): StoredLayout | null {
  try {
    const layout: unknown = JSON.parse(raw ?? "");
    return isRecord(layout) && isUnknownArray(layout.cells) ? { ...layout, cells: layout.cells } : null;
  } catch {
    return null;
  }
}

const keyOf = (stored: Stored): string | null =>
  activityKeyOf({ session: isUuid(stored.session) ? stored.session : null, remoteHost: isRemoteHostId(stored.remoteHost) ? stored.remoteHost : undefined });

/** Whether a stored cell is one of `known` (`cellOfSession`) other than `cell`, and so never `cell`, even once its row is gone. */
const isAnother = (other: Stored, cell: Cell, known: ReadonlySet<string>): boolean => other.id !== cell.id && known.has(cellOfSession(keyOf(other), other.id));

/** The stored cell that is `cell`: of the same session AND the same opening of it (cellOpening.ts), whatever its id. Its own
 *  id is preferred, and is enough when the stored opening is older: a tab of an older version writes none. */
function placeOf(cells: readonly unknown[], cell: Cell, known: ReadonlySet<string>): number {
  const [was, opening] = [activityKeyOf(cell), openingOf(cell)];
  const isIt = (other: Stored): boolean => (other.id === cell.id ? was === null || openingOf(other) <= opening : was !== null && openingOf(other) === opening);
  const places = cells.flatMap((other, i) =>
    isRecord(other) && keyOf(other) === was && isIt(other) && !isAnother(other, cell, known) ? [{ i, id: other.id }] : [],
  );
  return (places.find(({ id }) => id === cell.id) ?? places[0])?.i ?? -1;
}

const uidOf = (cell: unknown): unknown => (isRecord(cell) ? cell.uid : undefined);

function without(layout: StoredLayout, at: number, zoomed: Cell | null, known: ReadonlySet<string>): StoredLayout {
  const cells = layout.cells.filter((_, i) => i !== at);
  if (typeof layout.expanded !== "number" || uidOf(layout.cells[at]) !== layout.expanded) return { ...layout, cells };
  const next = zoomed === null ? undefined : cells[placeOf(cells, zoomed, known)];
  return { ...layout, cells, expanded: uidOf(next) ?? null };
}

/** `now` as a new stored cell: its own was left out while it waited for a session, or is gone or another tab's. */
function withAdded(layout: StoredLayout, now: Cell): StoredLayout {
  const uids = layout.cells.map(uidOf).filter((uid): uid is number => Number.isSafeInteger(uid));
  const isIdTaken = layout.cells.some((other) => isRecord(other) && other.id === now.id);
  const id = isIdTaken ? newCellId() : now.id;
  return { ...layout, cells: [...layout.cells, { ...now, id, uid: uids.reduce((a, b) => Math.max(a, b), -1) + 1 }] };
}

function patched(layout: StoredLayout, at: number, { cell, now }: { cell: Cell; now: Cell }): StoredLayout {
  const news = { session: now.session, openedAt: now.openedAt, ...(now.cwd === cell.cwd ? {} : { cwd: now.cwd }) };
  return { ...layout, cells: layout.cells.map((other, i) => (i === at && isRecord(other) ? { ...other, ...news } : other)) };
}

type IsLeft = (other: unknown, i: number) => boolean;

/** The enlarged cell's uid once only the cells `isLeft` answers for remain: `winner` when the enlarged one is not left. */
const enlargedAfter = (layout: StoredLayout, isLeft: IsLeft, winner: unknown): unknown =>
  layout.cells.some((other, i) => uidOf(other) === layout.expanded && !isLeft(other, i)) ? (winner ?? null) : layout.expanded;

/** `cell` given the session of `now`, which another tab may have a stored cell for: the one opened later is kept. */
function withNewSession(layout: StoredLayout, at: number, { cell, now, others }: CellChange & { now: Cell }): StoredLayout {
  const key = activityKeyOf(now);
  const here = withCells(new Set(), others);
  const isTheirs = (other: unknown, i: number): boolean => i !== at && key !== null && isRecord(other) && keyOf(other) === key && !isAnother(other, now, here);
  const later = layout.cells.find((other, i) => isTheirs(other, i) && isRecord(other) && openingOf(other) > openingOf(now));
  const isLeft: IsLeft = (other, i) => (later ? i !== at : !isTheirs(other, i));
  const left = { ...layout, cells: layout.cells.filter(isLeft) };
  if (later) return { ...left, expanded: enlargedAfter(layout, isLeft, uidOf(later)) };
  if (at < 0) {
    const added = withAdded(left, now);
    return { ...added, expanded: enlargedAfter(layout, isLeft, uidOf(added.cells[added.cells.length - 1])) };
  }
  const cells = patched(layout, at, { cell, now }).cells.filter((_, i) => isLeft(layout.cells[i], i));
  return { ...layout, cells, expanded: enlargedAfter(layout, isLeft, uidOf(layout.cells[at])) };
}

function changed(layout: StoredLayout, change: CellChange, cellsHad: ReadonlySet<string>): StoredLayout {
  const { cell, now, others, zoomed } = change;
  const known = withCells(cellsHad, others);
  const at = placeOf(layout.cells, cell, known);
  if (now !== null && activityKeyOf(now) !== activityKeyOf(cell)) return withNewSession(layout, at, { ...change, now });
  if (at < 0) return layout;
  return now === null ? without(layout, at, zoomed, known) : patched(layout, at, { cell, now });
}

const withKey = (sessions: ReadonlySet<string>, key: string | null, isIn: boolean): Set<string> => {
  const rest = [...sessions].filter((session) => session !== key);
  return new Set(isIn && key !== null ? [...rest, key] : rest);
};

/** The memory once `text` is stored: of the session the cell had, and of the one it has now, only what the cells here show. */
function remembered(memory: SaveMemory, before: StoredLayout, text: string, { cell, now, others }: CellChange): SaveMemory {
  const was = activityKeyOf(cell);
  const keys = [was, now === null ? null : activityKeyOf(now)];
  const here = [...others, ...(now === null ? [] : [now])].filter((other) => keys.includes(activityKeyOf(other)));
  const isHere = (key: string | null) => here.some((other) => activityKeyOf(other) === key);
  // One past the reader's cap is not read back, and must not be taken later for one another tab closed.
  const readBack = new Set((parseGridState(text)?.cells ?? []).map(activityKeyOf));
  // Gone before this change: another tab closed it, which the next save must still see of a cell left here.
  const wasGone = was !== null && isHere(was) && !before.cells.some((other) => isRecord(other) && keyOf(other) === was);
  const isStored = (key: string | null): boolean => (wasGone && key === was ? memory.lastStored.has(key ?? "") : isHere(key) && readBack.has(key));
  return {
    ...memory,
    lastStored: keys.reduce((sessions, key) => withKey(sessions, key, isStored(key)), new Set(memory.lastStored)),
    mineBefore: keys.reduce((sessions, key) => withKey(sessions, key, isHere(key)), new Set(memory.mineBefore)),
    closedElsewhere: isHere(was) ? memory.closedElsewhere : withKey(memory.closedElsewhere, was, false),
    openings: latestOpenings(new Map([...memory.openings].filter(([key]) => key !== was)), here),
    cellsHad: withCells(memory.cellsHad, here),
  };
}

/** What to store for `change` over the stored text `raw`, and the memory once it is stored. Null when nothing is stored. */
export function changeStoredCell(raw: string | null, memory: SaveMemory, change: CellChange): { text: string; memory: SaveMemory } | null {
  const before = layoutIn(raw);
  if (!before) return null;
  const { cell, now } = change;
  const text = JSON.stringify(changed(before, change, memory.cellsHad));
  // The session it had: what is known of who opened and closed it still holds.
  if (now !== null && activityKeyOf(now) === activityKeyOf(cell)) return { text, memory };
  return { text, memory: remembered(memory, before, text, change) };
}
