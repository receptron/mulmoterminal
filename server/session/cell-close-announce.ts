// The server's "this session's cell should close" decision, announced by session id so a grid can
// drop a cell whose terminal never connected (#4073). Set by the server once pub/sub exists.
import { messageOf } from "../errors.js";
import { CELL_CLOSE_CHANNEL, type CellCloseEvent } from "../../common/cellCloseChannel.js";

type CellCloseListener = (sessionId: string) => void;

let listener: CellCloseListener | null = null;

export function onCellCloseDecided(next: CellCloseListener | null): void {
  listener = next;
}

/** The announcement is extra: a listener that throws is logged, and the close carries on. */
export function announceCellClose(sessionId: string): void {
  try {
    listener?.(sessionId);
  } catch (err) {
    console.warn(`[cell-close] could not announce ${sessionId}: ${messageOf(err)}`);
  }
}

/** The production wiring: every decision goes out on the cell-close channel of `publish`. */
export function publishCellClosesOn(publish: (channel: string, data: CellCloseEvent) => void): void {
  onCellCloseDecided((sessionId) => publish(CELL_CLOSE_CHANNEL, { sessionId }));
}
