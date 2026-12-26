// Finding the rollout a reattached codex is writing when the cell's mapping is gone (#3283): the
// session's tmux panes, every process under them, and the one rollout those processes hold open for
// writing — a reader such as `tail` is not the conversation's writer.
// On Windows the question is turned round (windows-open-files.ts): which rollouts under the root a codex of that tree has open.
// The listings are injected so the walk is tested without tmux or lsof; the rule is pickOpenRollout.
import { posix, win32 } from "node:path";
import { canonicalPath } from "../../../infra/fs/canonical-path.js";
import { psmuxFirstPanePidsAsync, tmuxHasSessionAsync, tmuxPanePidsBySessionAsync } from "../../../infra/process/tmux.js";
import { listProcessRows, type ProcessRow } from "../../../infra/process/process-list.js";
import { writableFilesOf } from "../../../infra/process/open-files.js";
import { windowsFilesOpenInCodex } from "../../../infra/process/windows-open-files.js";
import { cutBelowAgents, listWindowsProcesses } from "../../../infra/process/windows-process-list.js";
import { childrenByParent, processTrees } from "../../list/session-cpu.js";
import { pickOpenRollout } from "../../../agents/codex/codex-open-rollout.js";

export interface OpenRolloutProbe {
  listPanePids: () => Promise<Map<string, number[]> | null>;
  /** Whether a session that is not listed is there all the same. */
  isUnlistedThere: (sessionId: string) => Promise<boolean>;
  /** "ended" when none of `roots`, known at `knownAtMs`, runs any more, where that is told. */
  listProcesses: (roots: readonly number[], knownAtMs: number) => Promise<Pick<ProcessRow, "pid" | "ppid">[] | "ended" | null>;
  /** At least those under `root`, of processes that ran at `knownAtMs`. */
  openFiles: (pids: readonly number[], knownAtMs: number, root: string) => Promise<string[] | null>;
  /** The rules of the paths that `openFiles` gives. */
  paths: typeof posix;
  canonical: (dir: string) => string;
}

const POSIX_PROBE: OpenRolloutProbe = {
  listPanePids: () => tmuxPanePidsBySessionAsync(),
  isUnlistedThere: async () => false,
  listProcesses: () => listProcessRows(),
  openFiles: (pids) => writableFilesOf(pids),
  paths: posix,
  canonical: canonicalPath,
};

const WINDOWS_PROBE: OpenRolloutProbe = {
  listPanePids: () => psmuxFirstPanePidsAsync(),
  // Each session has a server of its own, and psmux leaves out one that is slow to answer without a word.
  isUnlistedThere: tmuxHasSessionAsync,
  listProcesses: async (roots, knownAtMs) => {
    const rows = await listWindowsProcesses(roots, knownAtMs);
    return Array.isArray(rows) ? cutBelowAgents(rows) : rows;
  },
  openFiles: (pids, knownAtMs, root) => windowsFilesOpenInCodex(pids, knownAtMs, canonicalPath(root), "rollout-*.jsonl"),
  paths: win32,
  canonical: canonicalPath,
};

const onWindows = process.platform === "win32";
const LIVE_PROBE = onWindows ? WINDOWS_PROBE : POSIX_PROBE;
const LIVE_AGENT_PROBE = onWindows ? WINDOWS_PROBE : { ...POSIX_PROBE, listPanePids: () => tmuxPanePidsBySessionAsync(true) };

async function processesUnder(panes: readonly number[], knownAtMs: number, probe: OpenRolloutProbe): Promise<number[] | "ended"> {
  if (panes.length === 0) return [];
  const rows = await probe.listProcesses(panes, knownAtMs);
  if (rows === "ended") return rows;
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
  const askedAtMs = Date.now();
  return (await rolloutOpenUnder((await probe.listPanePids())?.get(sessionId) ?? [], askedAtMs, root, claimed, probe)) ?? null;
}

/** The same of the agent's own pane alone, or undefined once tmux has no such pane or its process is known to have ended. */
export async function findRolloutOfAgentPane(
  sessionId: string,
  root: string,
  claimed: ReadonlySet<string>,
  probe: OpenRolloutProbe = LIVE_AGENT_PROBE,
): Promise<string | null | undefined> {
  const askedAtMs = Date.now();
  const panes = await probe.listPanePids();
  if (panes === null) return null;
  const own = panes.get(sessionId);
  if (own === undefined) return (await probe.isUnlistedThere(sessionId)) ? null : undefined;
  // On psmux a session can go on in a pane beside the agent's.
  if (own.length === 0) return undefined;
  return rolloutOpenUnder(own, askedAtMs, root, claimed, probe);
}

async function rolloutOpenUnder(
  panes: readonly number[],
  knownAtMs: number,
  root: string,
  claimed: ReadonlySet<string>,
  probe: OpenRolloutProbe,
): Promise<string | null | undefined> {
  const pids = await processesUnder(panes, knownAtMs, probe);
  if (pids === "ended") return undefined;
  if (pids.length === 0) return null;
  const open = await probe.openFiles(pids, knownAtMs, root);
  // Resolved after the answer: a root that leads elsewhere by now matches nothing in it.
  return open === null ? null : pickOpenRollout(open, { listed: root, canonical: probe.canonical(root) }, claimed, probe.paths);
}
