import { messageOf } from "../errors.js";
import { CELL_CLOSE_CHANNEL, type CellCloseEvent } from "../../common/cellCloseChannel.js";

type CellCloseListener = (event: CellCloseEvent) => void;

let listener: CellCloseListener | null = null;

export function onCellCloseDecided(next: CellCloseListener | null): void {
  listener = next;
}

/** The announcement is extra: a listener that throws is logged, and the close carries on. */
export function announceCellClose(sessionId: string, closeId: string): void {
  try {
    listener?.({ sessionId, closeId });
  } catch (err) {
    console.warn(`[cell-close] could not announce ${sessionId}: ${messageOf(err)}`);
  }
}

export function publishCellClosesOn(publish: (channel: string, data: CellCloseEvent) => void): void {
  onCellCloseDecided((event) => publish(CELL_CLOSE_CHANNEL, event));
}
