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

function rememberClosed(sessionId: string): void {
  closedIds.add(sessionId);
  if (closedIds.size > CLOSED_IDS_KEPT) closedIds.delete(closedIds.values().next().value ?? sessionId);
}

/** Drop the cells the server's cell-close notice names (#4073). The slot is released, not
 *  terminated: the session is already over, and a terminate sent now could reap whatever resumed
 *  the id since. */
export function useCellCloseNotice(cells: () => readonly Cell[], drop: (uid: number) => void): void {
  const { subscribe } = usePubSub();
  const unsubscribe = subscribe(CELL_CLOSE_CHANNEL, (data) => {
    if (!isCellCloseEvent(data)) return;
    rememberClosed(data.sessionId);
    cellsLeftByClose(cells(), data.sessionId).forEach((cell) => {
      release(cellSlotKey(cell.id));
      // A cell closed before it ever mounted never reached the attach that consumes its focus hold.
      takeAttachFocusHold(cellSlotKey(cell.id));
      drop(cell.uid);
    });
  });
  onBeforeUnmount(unsubscribe);
}
