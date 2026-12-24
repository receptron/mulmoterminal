// Whether the agent's own pane is there right now, as `tmuxAgentsHeld` sees it: synchronous and time-bounded, for the check
// beside a write.
import { splitLines } from "../fs/split-lines.js";
import { IS_AGENTS_PANE_FORMAT } from "./tmux-key-route.js";
import { tmuxIsPsmux, tmuxPaneTarget, tmuxQuick, tmuxSessionTarget } from "./tmux.js";

/** False when tmux does not say. */
export const tmuxHoldsAgentNow = (id: string): boolean => {
  // psmux starts a pane without the recorder it is known by.
  if (tmuxIsPsmux()) return tmuxQuick(["has-session", "-t", tmuxSessionTarget(id)]).status === 0;
  const panes = tmuxQuick(["list-panes", "-s", "-t", tmuxPaneTarget(id), "-F", IS_AGENTS_PANE_FORMAT]);
  return panes.status === 0 && splitLines(panes.stdout).includes("1");
};
