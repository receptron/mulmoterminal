import { isRecord } from "./isRecord.js";

// The pub/sub channel carrying "the agent's own store now calls this session something else". A
// `/rename` starts and ends no turn, so nothing else tells an open cell to read its name again.
//
// Not a field of the `sessions` row, for ptyOpenedChannel.ts's reason: every consumer of that
// channel reads a row as attention state.
export const SESSION_NAME_CHANNEL = "session-name";

export interface SessionNameEvent {
  sessionId: string;
  /** null when the session no longer has a name. */
  name: string | null;
}

export const isSessionNameEvent = (data: unknown): data is SessionNameEvent =>
  isRecord(data) && typeof data.sessionId === "string" && (data.name === null || typeof data.name === "string");
