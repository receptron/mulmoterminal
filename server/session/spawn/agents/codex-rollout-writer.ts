// Whether a rollout that has just appeared is written by a codex other than a session's own (#4345). codex keeps its rollout
// open for as long as it runs, so the process that has it open for writing says whose it is.
import { writersOf } from "../../../infra/process/open-files.js";
import { listProcessDetails, type ProcessDetail } from "../../../infra/process/process-list.js";
import { tmuxPanePidsBySessionAsync } from "../../../infra/process/tmux.js";
import { childrenByParent, processTree } from "../../list/session-cpu.js";
import type { PtyEntry } from "../../types.js";

export interface WriterProbe {
  writers: (file: string) => Promise<number[] | null>;
  listProcesses: () => Promise<ProcessDetail[] | null>;
  panePids: (ofAgents: boolean) => Promise<Map<string, number[]> | null>;
}

const LIVE_PROBE: WriterProbe = { writers: writersOf, listProcesses: listProcessDetails, panePids: tmuxPanePidsBySessionAsync };

/** codex's background server writes for every codex that is connected to it, a session's own included. One started without
 *  `--listen` serves only the program that started it. */
const isSharedServer = (command: string): boolean => /\bapp-server\b.*\s--listen\b/.test(command);

type OwnTerminal = Pick<PtyEntry, "tmux"> & { term: Pick<PtyEntry["term"], "pid"> };

// A session from before the exit recorder has no pane marked as its agent's.
async function ownRoots(sessionId: string, terminal: OwnTerminal, probe: WriterProbe): Promise<number[] | undefined> {
  if (!terminal.tmux) return [terminal.term.pid];
  return (await probe.panePids(true))?.get(sessionId) ?? (await probe.panePids(false))?.get(sessionId);
}

/** True only when it is known: false where the writer cannot be named (no lsof, already closed) or serves several. */
export async function isWrittenByAnother(sessionId: string, terminal: OwnTerminal, file: string, probe: WriterProbe = LIVE_PROBE): Promise<boolean> {
  const writers = new Set(await probe.writers(file));
  if (writers.size === 0) return false;
  const [rows, roots] = await Promise.all([probe.listProcesses(), ownRoots(sessionId, terminal, probe)]);
  const writing = rows?.filter((row) => writers.has(row.pid)) ?? [];
  if (rows === null || roots === undefined || writing.length === 0) return false;
  const children = childrenByParent(rows);
  const own = new Set(roots.flatMap((root) => processTree(root, children)));
  return writing.every((row) => !own.has(row.pid) && !isSharedServer(row.command));
}
