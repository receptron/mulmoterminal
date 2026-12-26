import { insertFor, unplacedCell, type GridState } from "./gridTabs";
import { cellSlotKey } from "./cellSlotKey";
import { isRecord } from "../../common/isRecord";
import { SESSION_UNPLACED_CHANNEL } from "../../common/sessionUnplacedChannel";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { holdFocusOnNextAttach } from "../composables/useTerminalConnections";

/** A row of /api/sessions/unplaced, as far as placing it goes. */
export type UnplacedRow = Record<string, unknown> & { id: string };

const isUnplacedRow = (row: unknown): row is UnplacedRow => isRecord(row) && typeof row.id === "string" && row.id !== "";

/** The row's cell is not to be shown, nor take the keyboard. */
export const isQuiet = (row: UnplacedRow): boolean => row.reveal === false;

const isSessionCreated = (data: unknown): boolean => isRecord(data) && data.event === "created";

type Subscribe = (channel: string, onMessage: (data: unknown) => void) => () => void;

/** Calls `place` when a session may have come to be without a cell. Not every agent's start is announced as "created", and the
 *  server can write down that it is to get a cell after that. */
export function whenOneIsToPlace(subscribe: Subscribe, place: () => void): () => void {
  const stops = [subscribe("sessions", (data) => isSessionCreated(data) && place()), subscribe(SESSION_UNPLACED_CHANNEL, place)];
  return () => stops.forEach((stop) => stop());
}

/** `place` for each connection, but the first when the user has come to the grid by a link. */
export function afterArrival(cameByLink: () => boolean, place: () => void): (isFirst: boolean) => void {
  return (isFirst) => {
    if (!isFirst || !cameByLink()) place();
  };
}

export async function unplacedRows(): Promise<UnplacedRow[]> {
  // The server may ask tmux first, and nobody asks again when this gives up.
  const res = await fetchWithTimeout("/api/sessions/unplaced", undefined, SLOW_COMMAND_TIMEOUT_MS);
  if (!res.ok) return [];
  const body: unknown = await res.json();
  return isRecord(body) && Array.isArray(body.sessions) ? body.sessions.filter(isUnplacedRow) : [];
}

// A cell placed with `reveal: false` (#4046) still mounts: the enlarged views park every cell live,
// and a tiled page renders its own, then or later when a sort reorders the page. Attaching a terminal
// focuses it, which would hand the next key the user types to a worker they cannot see. So the cell's
// terminal is told, before it can render, to leave focus alone on its first attach, whenever that is.
export function placeUnplacedRow(state: GridState, afterUid: number, row: UnplacedRow, fallbackCwd: string | null): GridState {
  const cell = unplacedCell(row.id, typeof row.cwd === "string" ? row.cwd : fallbackCwd, row.agent);
  const placed = insertFor(row.reveal)(state, afterUid, cell);
  // insertCellAfter gives the new cell `state.nextUid`; a full grid adds none, so holds nothing.
  const added = placed.cells.find((candidate) => candidate.uid === state.nextUid);
  if (isQuiet(row) && added) holdFocusOnNextAttach(cellSlotKey(added.id));
  return placed;
}
