// Whose cell a stored one is, when two tabs hold a cell for the same session (#4220). The session was opened again in
// the cell with the later `openedAt`, so that is the one to keep. A cell's id does not say it: a save gives a cell a new
// one, a layout from before cells had ids reads with other ones each time, and two tabs can each adopt one session.
import type { Cell } from "./gridTabs";
import { activityKeyOf } from "./remoteCell";

/** By session (`activityKeyOf`): when it was opened. */
export type Openings = ReadonlyMap<string, number>;

export const isOpenedAt = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;

/** 0 for a cell nobody opened by hand, or one stored before this was kept. Two such cells are not told apart. */
export const openingOf = (cell: { openedAt?: unknown }): number => (isOpenedAt(cell.openedAt) ? cell.openedAt : 0);

const withOpening = (openings: Openings, key: string, at: number): Openings => new Map([...openings, [key, Math.max(at, openings.get(key) ?? 0)]]);

/** One cell of one session, to tell two cells for a session apart where no opening does. */
export const cellOfSession = (key: string | null, id: unknown): string => JSON.stringify([key, id]);

/** `known` with each of `cells` that has a session. */
export const withCells = (known: ReadonlySet<string>, cells: readonly Cell[]): ReadonlySet<string> =>
  new Set([...known, ...cells.filter(({ session }) => session !== null).map((cell) => cellOfSession(activityKeyOf(cell), cell.id))]);

/** `cell` given its session now. One with no session yet gets its time with it (`setSession`). */
export const openedNow = <T extends Pick<Cell, "session" | "openedAt">>(cell: T, now = Date.now()): T =>
  cell.session === null ? cell : { ...cell, openedAt: now };

/** The latest opening of each session, of those in `known` and in `cells`. */
export const latestOpenings = (known: Openings, cells: readonly Cell[]): Openings =>
  cells.reduce((openings, cell) => {
    const key = activityKeyOf(cell);
    return key === null ? openings : withOpening(openings, key, openingOf(cell));
  }, known);

/** The cells of the sessions opened later than `known` says, or that it does not hold: one a session, the latest. */
export function openedSince<T extends Pick<Cell, "session" | "remoteHost" | "openedAt">>(cells: readonly T[], known: Openings): Map<string, T> {
  const since = new Map<string, T>();
  cells.forEach((cell) => {
    const key = activityKeyOf(cell);
    if (key === null || openingOf(cell) <= (known.get(key) ?? -1)) return;
    const other = since.get(key);
    if (!other || openingOf(cell) > openingOf(other)) since.set(key, cell);
  });
  return since;
}
