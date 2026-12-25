// Whether a muse session was begun by a session's own muse (#4329): the process that its log names is the very one that was
// started for that session, not a muse that it runs itself, and was already running when that was written down. A pid alone is
// not enough, as numbers are used again.
import { listProcessDetails, type ProcessDetail } from "../../../infra/process/process-list.js";
import { tmuxPanePidsBySessionAsync } from "../../../infra/process/tmux.js";
import type { StarterAnswer } from "../../../agents/muse/muse-watch.js";
import type { PtyEntry } from "../../types.js";

export interface StarterProbe {
  /** With `startedAt` in UTC: a local time comes twice when the clocks go back. */
  listProcesses: () => Promise<ProcessDetail[] | null>;
  /** Of the agents alone: a muse that the user runs in a shell beside one is not that session's. */
  agentPanes: () => Promise<Map<string, number[]> | null>;
}

const LIVE_PROBE: StarterProbe = { listProcesses: () => listProcessDetails({ TZ: "UTC0" }), agentPanes: () => tmuxPanePidsBySessionAsync(true) };

type OwnTerminal = Pick<PtyEntry, "tmux"> & { term: Pick<PtyEntry["term"], "pid"> };

// `ps` tells a start in whole seconds, and on Linux reckons it from the boot time.
const START_SLACK_MS = 1000;

/** Which processes are the agent: in tmux what its pane's exit recorder runs (tmux-pane-exit.ts), else the terminal's own. */
async function agentTest(sessionId: string, terminal: OwnTerminal, probe: StarterProbe): Promise<((row: ProcessDetail) => boolean) | "over" | null> {
  if (!terminal.tmux) return (row) => row.pid === terminal.term.pid;
  const allPanes = await probe.agentPanes();
  if (allPanes === null) return null;
  const panes = allPanes.get(sessionId);
  return panes ? (row) => panes.includes(row.ppid) : "over";
}

export async function startedByOwn(sessionId: string, terminal: OwnTerminal, probe: StarterProbe = LIVE_PROBE): Promise<StarterAnswer> {
  const isAgent = await agentTest(sessionId, terminal, probe);
  if (isAgent === null || isAgent === "over") return isAgent;
  const rows = await probe.listProcesses();
  if (rows === null) return null;
  const startedAtMs = new Map(rows.filter(isAgent).map((row) => [row.pid, Date.parse(`${row.startedAt} UTC`)]));
  return ({ pid, recordedAtMs }) => {
    const startedAt = startedAtMs.get(pid);
    return startedAt !== undefined && recordedAtMs >= startedAt - START_SLACK_MS;
  };
}
