// Whether a muse session was begun by a session's own muse (#4329): the process that its log names is under that session's
// terminal, and was already running when it was written down. A pid alone is not enough, as numbers are used again.
import { listProcessDetails, type ProcessDetail } from "../../../infra/process/process-list.js";
import { tmuxPanePidsBySessionAsync } from "../../../infra/process/tmux.js";
import type { StarterAnswer } from "../../../agents/muse/muse-watch.js";
import { childrenByParent, processTrees } from "../../list/session-cpu.js";
import type { PtyEntry } from "../../types.js";

export interface StarterProbe {
  listProcesses: () => Promise<ProcessDetail[] | null>;
  /** Of the agents alone: a muse that the user runs in a shell beside one is not that session's. */
  agentPanes: () => Promise<Map<string, number[]> | null>;
}

const LIVE_PROBE: StarterProbe = { listProcesses: () => listProcessDetails(), agentPanes: () => tmuxPanePidsBySessionAsync(true) };

type OwnTerminal = Pick<PtyEntry, "tmux"> & { term: Pick<PtyEntry["term"], "pid"> };

const MS_PER_SECOND = 1000;
// `ps` tells a process's age in whole seconds.
const CLOCK_SLACK_MS = 2000;

async function ownRoots(sessionId: string, terminal: OwnTerminal, probe: StarterProbe): Promise<number[] | "over" | null> {
  if (!terminal.tmux) return [terminal.term.pid];
  const panes = await probe.agentPanes();
  return panes && (panes.get(sessionId) ?? "over");
}

export async function startedByOwn(sessionId: string, terminal: OwnTerminal, probe: StarterProbe = LIVE_PROBE): Promise<StarterAnswer> {
  const roots = await ownRoots(sessionId, terminal, probe);
  if (roots === null || roots === "over") return roots;
  // From before the listing: a late answer then makes a process look older, never younger than a session it began.
  const askedAtMs = Date.now();
  const rows = await probe.listProcesses();
  if (rows === null) return null;
  const own = processTrees(roots, childrenByParent(rows));
  const begunAtMs = new Map(rows.filter((row) => own.has(row.pid)).map((row) => [row.pid, askedAtMs - row.elapsedSeconds * MS_PER_SECOND]));
  return ({ pid, recordedAtMs }) => {
    const begun = begunAtMs.get(pid);
    return begun !== undefined && recordedAtMs >= begun - CLOCK_SLACK_MS;
  };
}
