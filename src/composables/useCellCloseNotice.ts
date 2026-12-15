import { onBeforeUnmount } from "vue";
import { usePubSub } from "./usePubSub";
import { CELL_CLOSE_CHANNEL, isCellCloseEvent } from "../../common/cellCloseChannel";
import { cellsLeftByClose } from "../components/cellsLeftByClose";
import { cellSlotKey } from "../components/cellSlotKey";
import type { Cell } from "../components/gridTabs";
import { release, takeAttachFocusHold } from "./useTerminalConnections";

// Enough for any page load's worth of closes; the oldest is forgotten first.
const CLOSED_IDS_KEPT = 500;
const closedIds = new Set<string>();

/** The server closed this session's cell during this page load. A placement whose answer was read
 *  before the close (the unplaced sweep, a spawn result) must not bring the cell back. */
export const closedByServer = (sessionId: string): boolean => closedIds.has(sessionId);

function remember(ids: Set<string>, sessionId: string): void {
  ids.add(sessionId);
  if (ids.size > CLOSED_IDS_KEPT) ids.delete(ids.values().next().value ?? sessionId);
}

// Long enough for a push delayed on a lossy socket; short enough that a push that was never
// delivered cannot swallow the next, unrelated close of the same id.
const FRAME_CLOSE_SPENDS_PUSH_MS = 60_000;
const closedByFrameAt = new Map<string, number>();

/** A cell closed itself on its exit frame. The push carrying the same decision can arrive seconds
 *  later on the other socket, after the user reopened the session, and must not take that cell. */
export function noteClosedByFrame(sessionId: string, now_ms: number = Date.now()): void {
  closedByFrameAt.set(sessionId, now_ms);
  if (closedByFrameAt.size > CLOSED_IDS_KEPT) closedByFrameAt.delete(closedByFrameAt.keys().next().value ?? sessionId);
}

function pushAlreadySpent(sessionId: string, now_ms: number): boolean {
  const closedAt_ms = closedByFrameAt.get(sessionId);
  closedByFrameAt.delete(sessionId);
  return closedAt_ms !== undefined && now_ms - closedAt_ms <= FRAME_CLOSE_SPENDS_PUSH_MS;
}

/** Drop the cells the server's cell-close notice names (#4073). The slot is released, not
 *  terminated: the session is already over, and a terminate sent now could reap whatever resumed
 *  the id since. */
export function useCellCloseNotice(cells: () => readonly Cell[], drop: (uid: number) => void): void {
  const { subscribe } = usePubSub();
  const unsubscribe = subscribe(CELL_CLOSE_CHANNEL, (data) => {
    if (!isCellCloseEvent(data)) return;
    remember(closedIds, data.sessionId);
    if (pushAlreadySpent(data.sessionId, Date.now())) return;
    cellsLeftByClose(cells(), data.sessionId).forEach((cell) => {
      release(cellSlotKey(cell.id));
      // A cell closed before it ever mounted never reached the attach that consumes its focus hold.
      takeAttachFocusHold(cellSlotKey(cell.id));
      drop(cell.uid);
    });
  });
  onBeforeUnmount(unsubscribe);
}
