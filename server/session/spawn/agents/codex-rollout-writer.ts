// Whether a rollout that has just appeared is written by a codex other than a session's own (#4345). codex keeps its rollout
// open for as long as it runs, so the process that has it open for writing says whose it is.
import path from "node:path";
import { writersOf } from "../../../infra/process/open-files.js";
import { listProcessDetails, type ProcessDetail } from "../../../infra/process/process-list.js";
import { tmuxPanePidsBySessionAsync } from "../../../infra/process/tmux.js";
import { childrenByParent, processTrees } from "../../list/session-cpu.js";
import type { PtyEntry } from "../../types.js";

export interface WriterProbe {
  writers: (file: string) => Promise<number[] | null>;
  listProcesses: () => Promise<ProcessDetail[] | null>;
  panePids: (ofAgents: boolean) => Promise<Map<string, number[]> | null>;
}

const LIVE_PROBE: WriterProbe = { writers: writersOf, listProcesses: listProcessDetails, panePids: tmuxPanePidsBySessionAsync };

/** codex's background server writes for every codex that is connected to it, a session's own included. One that talks over
 *  stdio serves only the program that started it. */
const servesSeveral = (args: readonly string[]): boolean => /(?:^| )--listen[ =](?!stdio)\S/.test(args.join(" "));

/** Whether a command can be that server. A prompt is in the command line too and can say the same words, so nothing but
 *  options may come before the subcommand. Any option may have a value: one that is not known to must not make a shared
 *  server another's, which would lose the session its own rollout, where the opposite only leaves the choice to timing. */
function maybeSharedServer(command: string): boolean {
  const words = command.split(/\s+/);
  const args = words.slice(words.findIndex((word) => path.basename(word) === "codex") + 1);
  const at = args.indexOf("app-server");
  if (at < 0) return false;
  const before = args.slice(0, at);
  const onlyOptions = !before.includes("--") && before.every((word, i) => word.startsWith("-") || before[i - 1]?.startsWith("-"));
  return onlyOptions && servesSeveral(args.slice(at));
}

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
  if (rows === null || roots === undefined) return false;
  const writing = rows.filter((row) => writers.has(row.pid));
  // One that has gone since may have been the session's own.
  if (writing.length < writers.size) return false;
  const own = processTrees(roots, childrenByParent(rows));
  return writing.every((row) => !own.has(row.pid) && !maybeSharedServer(row.command));
}
