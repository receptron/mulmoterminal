// Whether a rollout that has just appeared is written by a codex other than a session's own (#4345). codex keeps its rollout
// open for as long as it runs, so the process that has it open for writing says whose it is.
import path from "node:path";
import { writersOf } from "../../../infra/process/open-files.js";
import { listProcessDetails, type ProcessDetail } from "../../../infra/process/process-list.js";
import { tmuxPanePidsBySessionAsync } from "../../../infra/process/tmux.js";
import { childrenByParent, processTrees } from "../../list/session-cpu.js";
import { agentRoots, type OwnTerminal, type PanePids } from "./agent-roots.js";

export interface WriterProbe {
  writers: (file: string) => Promise<number[] | null>;
  listProcesses: () => Promise<ProcessDetail[] | null>;
  panePids: PanePids;
}

const LIVE_PROBE: WriterProbe = { writers: writersOf, listProcesses: listProcessDetails, panePids: tmuxPanePidsBySessionAsync };

/** codex's background server writes for every codex that is connected to it, a session's own included. One that talks over
 *  stdio serves only the program that started it. */
const servesSeveral = (words: readonly string[]): boolean => /(?:^| )--listen[ =](?!stdio)\S/.test(words.join(" "));

const isOption = (word: string): boolean => word.startsWith("-") && word !== "--";

/** Whether a command can be that server: false only when it is clearly another one, that is when a prompt or another
 *  subcommand follows its `codex`. The words come without the borders of the arguments, so an option's value or the
 *  program's path can be several words and hold a `codex` too: each one has to say so. In doubt it is the server, on
 *  purpose: that leaves the choice to timing, where the opposite would lose the session its own rollout. */
function maybeSharedServer(command: string): boolean {
  const words = command.split(/\s+/);
  const at = words.lastIndexOf("app-server");
  if (at < 0) return false;
  const isCodex = (word = ""): boolean => path.basename(word).startsWith("codex");
  const afterEachCodex = words.slice(1, at + 1).filter((_word, i) => isCodex(words[i]));
  const isOtherCommand = isCodex(words[0]) && afterEachCodex.every((word) => word !== "app-server" && !isOption(word));
  return !isOtherCommand && servesSeveral(words);
}

/** True only when it is known: false where the writer cannot be named (no lsof, already closed) or serves several. */
export async function isWrittenByAnother(sessionId: string, terminal: OwnTerminal, file: string, probe: WriterProbe = LIVE_PROBE): Promise<boolean> {
  const writers = new Set(await probe.writers(file));
  if (writers.size === 0) return false;
  const [rows, roots] = await Promise.all([probe.listProcesses(), agentRoots(sessionId, terminal, probe.panePids)]);
  if (rows === null || roots === undefined) return false;
  const writing = rows.filter((row) => writers.has(row.pid));
  // One that has gone since may have been the session's own.
  if (writing.length < writers.size) return false;
  const own = processTrees(roots, childrenByParent(rows));
  return writing.every((row) => !own.has(row.pid) && !maybeSharedServer(row.command));
}
