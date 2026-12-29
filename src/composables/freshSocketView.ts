import type { ConnViewState } from "./connViewFrames";

/** What a reconnect resets: these belonged to the old socket, and the server sends them again to the new one. */
export const freshSocketView = (serverCwd: string | null): Partial<ConnViewState> => ({
  serverCwd,
  inCopyMode: false,
  copyModeAtTop: false,
  scrolledUpInApp: false,
  heatLevel: 0,
  activeAgents: 0,
  isSilent: false,
  commandExited: false,
});
