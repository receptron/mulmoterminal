import { messageOf } from "../errors.js";
import { CELL_CLOSE_CHANNEL, type CellCloseEvent } from "../../common/cellCloseChannel.js";
import { closeMark, isSessionClosed, lastCloseOf } from "./closed-sessions.js";
import { sessionConfirmedGone } from "./cell-close-rules.js";

type CellCloseListener = (event: CellCloseEvent) => void;

let listener: CellCloseListener | null = null;

export function onCellCloseDecided(next: CellCloseListener | null): void {
  listener = next;
}

/** The announcement is extra: a listener that throws is logged, and the close carries on. */
export function announceCellClose(sessionId: string): void {
  try {
    listener?.({ sessionId, close: closeMark(lastCloseOf(sessionId)) });
  } catch (err) {
    console.warn(`[cell-close] could not announce ${sessionId}: ${messageOf(err)}`);
  }
}

/** Announce once tmux has answered without the id, unless the session was opened again meanwhile: its cell is a new one.
 *  Settles on publication, not delivery. */
export async function announceOnceTmuxLacks(
  sessionId: string,
  heldSessionIds: () => Promise<readonly string[] | null>,
  announce: (id: string) => void = announceCellClose,
): Promise<void> {
  try {
    if (sessionConfirmedGone(await heldSessionIds(), sessionId) && isSessionClosed(sessionId)) announce(sessionId);
  } catch (err) {
    console.warn(`[cell-close] could not confirm ${sessionId} ended: ${messageOf(err)}`);
  }
}

export function publishCellClosesOn(publish: (channel: string, data: CellCloseEvent) => void): void {
  onCellCloseDecided((event) => publish(CELL_CLOSE_CHANNEL, event));
}
