import { onBeforeUnmount } from "vue";
import { usePubSub } from "./usePubSub";
import { CELL_CLOSE_CHANNEL, isCellCloseEvent } from "../../common/cellCloseChannel";
import { cellsLeftByClose } from "../components/cellsLeftByClose";
import type { Cell } from "../components/gridTabs";
import { connView } from "./useTerminalConnections";

const connected = (slot: string): boolean => connView.get(slot)?.status === "connected";

/** Close the cells the server's cell-close notice leaves without a connection to hear it (#4073):
 *  a cell on a tiled page not on screen never connected, so its exit frame had no socket. */
export function useCellCloseNotice(cells: () => readonly Cell[], close: (uid: number) => void): void {
  const { subscribe } = usePubSub();
  const unsubscribe = subscribe(CELL_CLOSE_CHANNEL, (data) => {
    if (isCellCloseEvent(data)) cellsLeftByClose(cells(), data.sessionId, connected).forEach(close);
  });
  onBeforeUnmount(unsubscribe);
}
