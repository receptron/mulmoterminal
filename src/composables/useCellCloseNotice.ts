import { onBeforeUnmount } from "vue";
import { usePubSub } from "./usePubSub";
import { CELL_CLOSE_CHANNEL, isCellCloseEvent } from "../../common/cellCloseChannel";
import { cellsLeftByClose } from "../components/cellsLeftByClose";
import { cellSlotKey } from "../components/cellSlotKey";
import type { Cell } from "../components/gridTabs";
import { slotLive, takeAttachFocusHold } from "./useTerminalConnections";

/** Drop the cells the server's cell-close notice names that never connected, so have no frame to hear
 *  (#4073): one on a page not shown since the load, or a worker added without being revealed. `cells`
 *  is only those a removal may take without moving a shown tile. */
export function useCellCloseNotice(cells: () => readonly Cell[], drop: (cell: Cell) => void): void {
  const { subscribe } = usePubSub();
  const unsubscribe = subscribe(CELL_CLOSE_CHANNEL, (data) => {
    if (!isCellCloseEvent(data)) return;
    cellsLeftByClose(cells(), data.sessionId, (cell) => slotLive(cellSlotKey(cell.id))).forEach((cell) => {
      // Its attach never ran, so the focus hold a hidden worker was added with is still waiting.
      takeAttachFocusHold(cellSlotKey(cell.id));
      drop(cell);
    });
  });
  onBeforeUnmount(unsubscribe);
}
