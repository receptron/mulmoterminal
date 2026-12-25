// Finding the rollout a reattached codex is writing when the cell's mapping is gone (#3283): the
// session's tmux panes, every process under them, and the one rollout those processes hold open for
// writing — a reader such as `tail` is not the conversation's writer.
// On Windows the question is turned round (windows-open-files.ts): which rollouts under the root a codex of that tree has open.
// The listings are injected so the walk is tested without tmux or lsof; the rule is pickOpenRollout.
import { posix, win32 } from "node:path";
import { canonicalPath } from "../../../infra/fs/canonical-path.js";
import { tmuxPanePidsBySessionAsync } from "../../../infra/process/tmux.js";
import { listProcessRows, type ProcessRow } from "../../../infra/process/process-list.js";
import { writableFilesOf } from "../../../infra/process/open-files.js";
import { windowsFilesOpenInCodex } from "../../../infra/process/windows-open-files.js";
import { listWindowsProcesses } from "../../../infra/process/windows-process-list.js";
import { childrenByParent, processTrees } from "../../list/session-cpu.js";
import { pickOpenRollout } from "../../../agents/codex/codex-open-rollout.js";

export interface OpenRolloutProbe {
  listPanePids: () => Promise<Map<string, number[]> | null>;
  listProcesses: () => Promise<Pick<ProcessRow, "pid" | "ppid">[] | null>;
  /** At least those under `root`, the resolved one. */
  openFiles: (pids: readonly number[], root: string) => Promise<string[] | null>;
  /** The rules of the paths that `openFiles` gives. */
  paths: typeof posix;
  canonical: (dir: string) => string;
}

const POSIX_PROBE: OpenRolloutProbe = {
  listPanePids: () => tmuxPanePidsBySessionAsync(),
  listProcesses: listProcessRows,
  openFiles: writableFilesOf,
  paths: posix,
  canonical: canonicalPath,
};

const WINDOWS_PROBE: OpenRolloutProbe = {
  listPanePids: () => tmuxPanePidsBySessionAsync(),
  listProcesses: listWindowsProcesses,
  openFiles: (pids, root) => windowsFilesOpenInCodex(pids, root, "rollout-*.jsonl"),
  paths: win32,
  canonical: canonicalPath,
};

// psmux runs no exit recorder, by which the agent's own pane is known. The only pane of a session is the agent's, short of
// one that the user opened beside an agent that has ended; of several it cannot be told.
const solePanes = (panes: ReadonlyMap<string, number[]>): Map<string, number[]> =>
  new Map([...panes].map(([id, pids]): [string, number[]] => [id, pids.length === 1 ? pids : []]));

async function windowsAgentPanes(): Promise<Map<string, number[]> | null> {
  const panes = await tmuxPanePidsBySessionAsync();
  return panes === null ? null : solePanes(panes);
}

const onWindows = process.platform === "win32";
const LIVE_PROBE = onWindows ? WINDOWS_PROBE : POSIX_PROBE;
const LIVE_AGENT_PROBE: OpenRolloutProbe = { ...LIVE_PROBE, listPanePids: onWindows ? windowsAgentPanes : () => tmuxPanePidsBySessionAsync(true) };

async function processesUnder(panes: readonly number[], probe: OpenRolloutProbe): Promise<number[]> {
  if (panes.length === 0) return [];
  const rows = await probe.listProcesses();
  if (rows === null) return [];
  return [...processTrees(panes, childrenByParent(rows))];
}

/** The rollout file this session's processes hold open, spelled under `root`, or null when there
 *  is none, more than one, it is claimed, or a listing could not be taken. */
export async function findOpenCodexRollout(
  sessionId: string,
  root: string,
  claimed: ReadonlySet<string>,
  probe: OpenRolloutProbe = LIVE_PROBE,
): Promise<string | null> {
  return rolloutOpenUnder((await probe.listPanePids())?.get(sessionId) ?? [], root, claimed, probe);
}

/** The same of the agent's own pane alone, or undefined once tmux has no such pane. */
export async function findRolloutOfAgentPane(
  sessionId: string,
  root: string,
  claimed: ReadonlySet<string>,
  probe: OpenRolloutProbe = LIVE_AGENT_PROBE,
): Promise<string | null | undefined> {
  const panes = await probe.listPanePids();
  if (panes === null) return null;
  const own = panes.get(sessionId);
  return own && rolloutOpenUnder(own, root, claimed, probe);
}

async function rolloutOpenUnder(panes: readonly number[], root: string, claimed: ReadonlySet<string>, probe: OpenRolloutProbe): Promise<string | null> {
  const pids = await processesUnder(panes, probe);
  if (pids.length === 0) return null;
  const canonical = probe.canonical(root);
  const open = await probe.openFiles(pids, canonical);
  return open === null ? null : pickOpenRollout(open, { listed: root, canonical }, claimed, probe.paths);
}
