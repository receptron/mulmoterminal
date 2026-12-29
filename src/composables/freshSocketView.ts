import type { ConnViewState } from "./connViewFrames";
import type { ConnStatus } from "./useTerminalConnections";

/** What a reconnect resets: these belonged to the old socket, and the server sends them again to the new one. */
export const freshSocketView = (serverCwd: string | null): Partial<ConnViewState> => ({
  serverCwd,
  inCopyMode: false,
  copyModeAtTop: false,
  scrolledUpInApp: false,
  heatLevel: 0,
  activeAgents: 0,
  commandExited: false,
});

/** Nothing measures a session for a page that is not connected to it, and one another page took over is never
 *  measured here again, so what was last measured goes with the connection. */
export function applyConnStatus(view: ConnViewState | undefined, status: ConnStatus): void {
  if (!view) return;
  view.status = status;
  if (status === "disconnected") Object.assign(view, { heatLevel: 0, activeAgents: 0 });
}
