import { tmuxCaptureHistoryAsync } from "../../infra/process/tmux.js";
import { ptys } from "../registry.js";
import { terminalHistoryOf } from "./terminal-history.js";

const inTmux = (sessionId: string): boolean | undefined => {
  const entry = ptys.get(sessionId);
  return entry ? entry.tmux === true : undefined;
};

export const captureTerminalHistory = (sessionId: string): Promise<string | null> =>
  terminalHistoryOf(sessionId, { inTmux, captureTmux: tmuxCaptureHistoryAsync });
