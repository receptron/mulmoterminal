import { isTerminalHistoryResponse } from "../../common/terminalHistory";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

/** A session's whole output, or null when it could not be read. `readBrowserBuffer` answers for a
 *  session without tmux, whose scrollback is in this browser's terminal. */
export async function readTerminalHistory(sessionId: string, readBrowserBuffer: () => string): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(`/api/terminal/${encodeURIComponent(sessionId)}/history`);
    const body: unknown = res.ok ? await res.json() : null;
    if (!isTerminalHistoryResponse(body)) return null;
    return body.text ?? readBrowserBuffer();
  } catch {
    return null;
  }
}
