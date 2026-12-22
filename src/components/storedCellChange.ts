// One cell changed in the stored layout, and nothing else of it (#4216). For what the server says of a cell nobody is
// using here: a save of this tab's whole grid would put its own old copy over what another tab has changed since.
//
// The stored TEXT is edited, not what parseGridState makes of it: that leaves out a cell still waiting for its session and
// any past the cap, and writing its answer back would delete them.
import { isRecord } from "../../common/isRecord";
import { isRemoteHostId } from "../../common/remoteHosts";
import { isUnknownArray } from "../../common/isUnknownArray";
import { isUuid, newCellId } from "./cellIds";
import { latestOpenings, openingOf } from "./cellOpening";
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

/** The stored cell of the same session, unless another tab opened it there since (cellOpening.ts). One still waiting for
 *  its session is known by its id, and so is the one meant when two hold the session:
 *  a row that is another of the cells `here` is never this one, even once this one's own row is gone. */
function placeOf(cells: readonly unknown[], cell: Cell, here: readonly Cell[]): number {
  const was = activityKeyOf(cell);
  const isIt = (other: Stored): boolean => (was === null ? other.id === cell.id : openingOf(other) <= openingOf(cell));
  const isAnother = ({ id }: Stored): boolean => id !== cell.id && here.some((sibling) => sibling.id === id && activityKeyOf(sibling) === was);
  const places = cells.flatMap((other, i) => (isRecord(other) && keyOf(other) === was && isIt(other) && !isAnother(other) ? [{ i, id: other.id }] : []));
  return (places.find(({ id }) => id === cell.id) ?? places[0])?.i ?? -1;
}

const uidOf = (cell: unknown): unknown => (isRecord(cell) ? cell.uid : undefined);

function without(layout: StoredLayout, at: number, { zoomed, others }: CellChange): StoredLayout {
  const cells = layout.cells.filter((_, i) => i !== at);
  if (typeof layout.expanded !== "number" || uidOf(layout.cells[at]) !== layout.expanded) return { ...layout, cells };
  const next = zoomed === null ? undefined : cells[placeOf(cells, zoomed, others)];
  return { ...layout, cells, expanded: uidOf(next) ?? null };
}

/** A cell given a session that has no stored cell to change: left out while it waited for one, or its last is gone or another tab's. */
function withAdded(layout: StoredLayout, now: Cell): StoredLayout {
  const uids = layout.cells.map(uidOf).filter((uid): uid is number => Number.isSafeInteger(uid));
  const isIdTaken = layout.cells.some((other) => isRecord(other) && other.id === now.id);
  const id = isIdTaken ? newCellId() : now.id;
  return { ...layout, cells: [...layout.cells, { ...now, id, uid: uids.reduce((a, b) => Math.max(a, b), -1) + 1 }] };
}

function changed(layout: StoredLayout, change: CellChange): StoredLayout {
  const { cell, now, others } = change;
  const at = placeOf(layout.cells, cell, others);
  if (at < 0) return now !== null && activityKeyOf(now) !== activityKeyOf(cell) ? withAdded(layout, now) : layout;
  if (now === null) return without(layout, at, change);
  const news = { session: now.session, openedAt: now.openedAt, ...(now.cwd === cell.cwd ? {} : { cwd: now.cwd }) };
  return { ...layout, cells: layout.cells.map((other, i) => (i === at && isRecord(other) ? { ...other, ...news } : other)) };
}

const withKey = (sessions: ReadonlySet<string>, key: string | null, isIn: boolean): Set<string> => {
  const rest = [...sessions].filter((session) => session !== key);
  return new Set(isIn && key !== null ? [...rest, key] : rest);
};

/** The memory once `text` is stored: of the session the cell had, and of the one it has now, only what the cells here show. */
function remembered(memory: SaveMemory, text: string, { cell, now, others }: CellChange): SaveMemory {
  const keys = [activityKeyOf(cell), now === null ? null : activityKeyOf(now)];
  const here = [...others, ...(now === null ? [] : [now])].filter((other) => keys.includes(activityKeyOf(other)));
  const isHere = (key: string | null) => here.some((other) => activityKeyOf(other) === key);
  // One past the reader's cap is not read back, and must not be taken later for one another tab closed.
  const readBack = new Set((parseGridState(text)?.cells ?? []).map(activityKeyOf));
  const [was] = keys;
  return {
    ...memory,
    lastStored: keys.reduce((sessions, key) => withKey(sessions, key, isHere(key) && readBack.has(key)), new Set(memory.lastStored)),
    mineBefore: keys.reduce((sessions, key) => withKey(sessions, key, isHere(key)), new Set(memory.mineBefore)),
    closedElsewhere: isHere(was ?? null) ? memory.closedElsewhere : withKey(memory.closedElsewhere, was ?? null, false),
    openings: latestOpenings(new Map([...memory.openings].filter(([key]) => key !== was)), here),
  };
}

/** What to store for `change` over the stored text `raw`, and the memory once it is stored. Null when nothing is stored. */
export function changeStoredCell(raw: string | null, memory: SaveMemory, change: CellChange): { text: string; memory: SaveMemory } | null {
  const before = layoutIn(raw);
  if (!before) return null;
  const { cell, now } = change;
  const text = JSON.stringify(changed(before, change));
  // The session it had: what is known of who opened and closed it still holds.
  if (now !== null && activityKeyOf(now) === activityKeyOf(cell)) return { text, memory };
  return { text, memory: remembered(memory, text, change) };
}
