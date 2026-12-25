// Whether a muse session was begun by a session's own muse (#4329): the process that its log names is under that session's
// terminal, and was already running when it was written down. A pid alone is not enough, as numbers are used again.
import { listProcessDetails, type ProcessDetail } from "../../../infra/process/process-list.js";
import { tmuxPanePidsBySessionAsync } from "../../../infra/process/tmux.js";
import type { MuseStart } from "../../../agents/muse/muse-start.js";
import { childrenByParent, processTrees } from "../../list/session-cpu.js";
import { agentRoots, type OwnTerminal, type PanePids } from "./agent-roots.js";

export interface StarterProbe {
  listProcesses: () => Promise<ProcessDetail[] | null>;
  panePids: PanePids;
}

const LIVE_PROBE: StarterProbe = { listProcesses: listProcessDetails, panePids: tmuxPanePidsBySessionAsync };

const MS_PER_SECOND = 1000;
// `ps` tells a process's age in whole seconds.
const CLOCK_SLACK_MS = 2000;

/** The question to ask of each start, or null when the processes cannot be told now. */
export async function startedByOwn(
  sessionId: string,
  terminal: OwnTerminal,
  probe: StarterProbe = LIVE_PROBE,
): Promise<((start: MuseStart) => boolean) | null> {
  const [rows, roots] = await Promise.all([probe.listProcesses(), agentRoots(sessionId, terminal, probe.panePids)]);
  if (rows === null || roots === undefined) return null;
  const listedAtMs = Date.now();
  const own = processTrees(roots, childrenByParent(rows));
  const begunAtMs = new Map(rows.filter((row) => own.has(row.pid)).map((row) => [row.pid, listedAtMs - row.elapsedSeconds * MS_PER_SECOND]));
  return ({ pid, recordedAtMs }) => recordedAtMs >= (begunAtMs.get(pid) ?? Infinity) - CLOCK_SLACK_MS;
}
