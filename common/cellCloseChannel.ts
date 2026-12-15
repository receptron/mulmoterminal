import { isRecord } from "./isRecord.js";

// The exit frame reaches only a cell with a mounted handler; one paged away would resume the session
// when it next connects. Not a `sessions` row field: that row is attention state for every reader.
export const CELL_CLOSE_CHANNEL = "cell-close";

export interface CellCloseEvent {
  sessionId: string;
  /** The same id the exit frame of this decision carries. */
  closeId: string;
}

export const isCellCloseEvent = (data: unknown): data is CellCloseEvent =>
  isRecord(data) && typeof data.sessionId === "string" && typeof data.closeId === "string";
