import { spawnCaptureAsync } from "./spawnCapture.js";

export const HISTORY_LIMIT_LINES = 20_000;

// Past what that many lines hold at any width a pane is likely to have.
const HISTORY_MAX_BYTES = 64 * 1024 * 1024;

/** Everything a pane still holds, history and screen, as plain text; null when tmux does not answer.
 *  `-J` puts a line the pane wrapped back into one. `server` is the option naming the tmux server. */
export async function captureHistory(server: readonly [flag: "-L" | "-S", name: string], paneTarget: string): Promise<string | null> {
  const args = [...server, "capture-pane", "-p", "-J", "-S", `-${HISTORY_LIMIT_LINES}`, "-t", paneTarget];
  const r = await spawnCaptureAsync("tmux", args, { maxBytes: HISTORY_MAX_BYTES });
  return r.status === 0 ? r.stdout : null;
}
