// One cell changed in the stored layout, and nothing else of it (#4216). For what the server says of a cell nobody is
// using here: a save of this tab's whole grid would put its own old copy over a session another tab has opened since.
//
// The stored TEXT is edited, not what parseGridState makes of it: that leaves out a cell still waiting for its session and
// any past the cap, and writing its answer back would delete them.
import { isRecord } from "../../common/isRecord";
import { isRemoteHostId } from "../../common/remoteHosts";
import { isUnknownArray } from "../../common/isUnknownArray";
import { isUuid } from "./cellIds";
import { latestOpenings, openingOf, type Openings } from "./cellOpening";
import type { SaveMemory } from "./gridLayoutToWrite";
import { parseGridState, type Cell } from "./gridTabs";
import { activityKeyOf } from "./remoteCell";

type Stored = Record<string, unknown>;
interface StoredLayout extends Stored {
  cells: unknown[];
}

/** One change: `cell` as this tab had it, `now` as it is (null when it has gone), and the cell enlarged since. */
export interface CellChange {
  cell: Cell;
  now: Cell | null;
  zoomed: Cell | null;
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
 *  its session is known by its id, and so is the one meant when two hold the session. */
function placeOf(cells: readonly unknown[], cell: Cell): number {
  const was = activityKeyOf(cell);
  const isIt = (other: Stored): boolean => (was === null ? other.id === cell.id : openingOf(other) <= openingOf(cell));
  const places = cells.flatMap((other, i) => (isRecord(other) && keyOf(other) === was && isIt(other) ? [{ i, id: other.id }] : []));
  return (places.find(({ id }) => id === cell.id) ?? places[0])?.i ?? -1;
}

const uidOf = (cell: unknown): unknown => (isRecord(cell) ? cell.uid : undefined);

function without(layout: StoredLayout, at: number, zoomed: Cell | null): StoredLayout {
  const cells = layout.cells.filter((_, i) => i !== at);
  if (typeof layout.expanded !== "number" || uidOf(layout.cells[at]) !== layout.expanded) return { ...layout, cells };
  const next = zoomed === null ? undefined : cells[placeOf(cells, zoomed)];
  return { ...layout, cells, expanded: uidOf(next) ?? null };
}

/** A cell given a session that has no stored cell to change: left out while it waited for one, or its last is gone or another tab's. */
function withAdded(layout: StoredLayout, now: Cell): StoredLayout {
  const uids = layout.cells.map(uidOf).filter((uid): uid is number => Number.isSafeInteger(uid));
  return { ...layout, cells: [...layout.cells, { ...now, uid: uids.reduce((a, b) => Math.max(a, b), -1) + 1 }] };
}

function changed(layout: StoredLayout, { cell, now, zoomed }: CellChange): StoredLayout {
  const at = placeOf(layout.cells, cell);
  if (at < 0) return now !== null && activityKeyOf(now) !== activityKeyOf(cell) ? withAdded(layout, now) : layout;
  if (now === null) return without(layout, at, zoomed);
  const news = { session: now.session, openedAt: now.openedAt, ...(now.cwd === cell.cwd ? {} : { cwd: now.cwd }) };
  return { ...layout, cells: layout.cells.map((other, i) => (i === at && isRecord(other) ? { ...other, ...news } : other)) };
}

const moved = (sessions: ReadonlySet<string>, from: string | null, to: string | null): Set<string> => {
  const rest = [...sessions].filter((session) => session !== from);
  return new Set(to === null ? rest : [...rest, to]);
};

const withoutOpening = (openings: Openings, session: string | null): Openings => new Map([...openings].filter(([key]) => key !== session));

/** What to store for `change` over the stored text `raw`, and the memory once it is stored. Null when nothing is stored. */
export function changeStoredCell(raw: string | null, memory: SaveMemory, change: CellChange): { text: string; memory: SaveMemory } | null {
  const before = layoutIn(raw);
  if (!before) return null;
  const { cell, now } = change;
  const text = JSON.stringify(changed(before, change));
  // The session it had: what is known of who opened and closed it still holds.
  if (now !== null && activityKeyOf(now) === activityKeyOf(cell)) return { text, memory };
  const [was, to] = [activityKeyOf(cell), now === null ? null : activityKeyOf(now)];
  // One past the reader's cap is not read back, and must not be taken later for one another tab closed.
  const readBack = parseGridState(text)?.cells.some((other) => to !== null && activityKeyOf(other) === to) ? to : null;
  const after = {
    lastStored: moved(memory.lastStored, was, readBack),
    mineBefore: moved(memory.mineBefore, was, to),
    closedElsewhere: moved(memory.closedElsewhere, was, null),
    openings: latestOpenings(withoutOpening(memory.openings, was), now === null ? [] : [now]),
  };
  return { text, memory: { ...memory, ...after } };
}
