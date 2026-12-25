import { isRecord } from "./isRecord.js";

/** GET /api/terminal/:sessionId/history. */
export interface TerminalHistoryResponse {
  /** null when the session runs without tmux: its scrollback is in the browser's own terminal, not on the host. */
  text: string | null;
}

export const isTerminalHistoryResponse = (value: unknown): value is TerminalHistoryResponse =>
  isRecord(value) && (value.text === null || typeof value.text === "string");
