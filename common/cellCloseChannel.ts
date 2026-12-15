import { isRecord } from "./isRecord.js";

// The pub/sub channel carrying "the server decided this session's cell should close" (#4073): the
// close route ended it, or the agent ended on its own in a way that closes its cell. The exit frame
// carries the same decision, but only to a cell that has a socket and a mounted handler to hear it;
// a cell on a tiled page not on screen has neither, and connecting it later would resume the session.
//
// A channel of its own rather than a field on the `sessions` row: every consumer of that channel
// reads a row as attention state, and the reap's `closed` row is published for a crash or a kept
// worktree too, which must not take the cell.
export const CELL_CLOSE_CHANNEL = "cell-close";

export interface CellCloseEvent {
  sessionId: string;
}

export const isCellCloseEvent = (data: unknown): data is CellCloseEvent => isRecord(data) && typeof data.sessionId === "string";
