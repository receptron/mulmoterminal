// Whether a rollout that has just appeared is written by a codex other than a session's own (#4345). codex keeps its rollout
// open for as long as it runs, so the process that has it open for writing says whose it is.
import path from "node:path";
import { writersOf } from "../../../infra/process/open-files.js";
import { listProcessDetails } from "../../../infra/process/process-list.js";
import { windowsCodexesWithOpen } from "../../../infra/process/windows-open-files.js";
import { cutBelowAgents, isCodexImage, listWindowsProcesses } from "../../../infra/process/windows-process-list.js";
import { psmuxFirstPanePidsAsync, tmuxPanePidsBySessionAsync } from "../../../infra/process/tmux.js";
import { childrenByParent, processTrees } from "../../list/session-cpu.js";
import type { PtyEntry } from "../../types.js";

interface RunningProcess {
  pid: number;
  ppid: number;
  /** Null when it may not be read (Windows). */
  command: string | null;
  /** Known on Windows, which soon gives a number again. */
  startedMs?: number;
  /** That it is the codex that the session was started with. Known on Windows, short of a codex under another name. */
  isOwnCodex?: boolean;
}

export interface WriterProbe {
  writers: (file: string) => Promise<number[] | null>;
  /** "ended" when the session's own, known by `roots` at `knownAtMs`, is seen to have ended. Without a need for them it does not wait for
   *  `roots`: a writer that ends meanwhile would be missing. */
  listProcesses: (roots: Promise<number[] | undefined>, knownAtMs: number) => Promise<RunningProcess[] | "ended" | null>;
  /** Whether `isOwnCodex` is told. */
  tellsOwnCodex: boolean;
  panePids: (ofAgents: boolean) => Promise<Map<string, number[]> | null>;
}

// psmux marks no pane as the agent's, but its first one is.
const psmuxPanePids: WriterProbe["panePids"] = async (ofAgents) => (ofAgents ? null : await psmuxFirstPanePidsAsync());

async function windowsProcesses(roots: Promise<number[] | undefined>, knownAtMs: number): Promise<RunningProcess[] | "ended" | null> {
  const known = await roots;
  const rows = known === undefined ? null : await listWindowsProcesses(known, knownAtMs);
  if (known === undefined || !Array.isArray(rows)) return rows;
  const started = processTrees(known, childrenByParent(cutBelowAgents(rows)));
  return rows.map((row) => ({ ...row, isOwnCodex: started.has(row.pid) && isCodexImage(row.image) }));
}

const LIVE_PROBE: WriterProbe =
  process.platform === "win32"
    ? { writers: windowsCodexesWithOpen, listProcesses: windowsProcesses, tellsOwnCodex: true, panePids: psmuxPanePids }
    : { writers: (file) => writersOf(file), listProcesses: () => listProcessDetails(), tellsOwnCodex: false, panePids: tmuxPanePidsBySessionAsync };

/** Whether a false answer of `isWrittenByAnother` says that it is the session's own. */
export const tellsOwnRollout = (): boolean => LIVE_PROBE.tellsOwnCodex;

/** codex's background server writes for every codex that is connected to it, a session's own included. One that talks over
 *  stdio serves only the program that started it. */
const servesSeveral = (words: readonly string[]): boolean => /(?:^| )--listen[ =](?!stdio)\S/.test(words.join(" "));

const isOption = (word: string): boolean => word.startsWith("-") && word !== "--";

/** Whether a command can be that server: false only when it is clearly another one, that is when a prompt or another
 *  subcommand follows its `codex`. The words come without the borders of the arguments, so an option's value or the
 *  program's path can be several words and hold a `codex` too: each one has to say so. In doubt it is the server, on
 *  purpose: that leaves the choice to timing, where the opposite would lose the session its own rollout. */
function maybeSharedServer(command: string | null): boolean {
  if (command === null) return true;
  const words = command.split(/\s+/);
  const at = words.lastIndexOf("app-server");
  if (at < 0) return false;
  const isCodex = (word = ""): boolean => path.basename(word).startsWith("codex");
  const afterEachCodex = words.slice(1, at + 1).filter((_word, i) => isCodex(words[i]));
  const isOtherCommand = isCodex(words[0]) && afterEachCodex.every((word) => word !== "app-server" && !isOption(word));
  return !isOtherCommand && servesSeveral(words);
}

type OwnTerminal = Pick<PtyEntry, "tmux"> & { term: Pick<PtyEntry["term"], "pid"> };

// A session from before the exit recorder, or on psmux, has no pane marked as its agent's.
async function ownRoots(sessionId: string, terminal: OwnTerminal, probe: WriterProbe): Promise<number[] | undefined> {
  if (!terminal.tmux) return [terminal.term.pid];
  return (await probe.panePids(true))?.get(sessionId) ?? (await probe.panePids(false))?.get(sessionId);
}

/** True only when it is known. Where the writer cannot be named or serves several it is null on Windows, whose answers take
 *  seconds, and false elsewhere. */
export async function isWrittenByAnother(sessionId: string, terminal: OwnTerminal, file: string, probe: WriterProbe = LIVE_PROBE): Promise<boolean | null> {
  const isUnknown = probe.tellsOwnCodex ? null : false;
  const askedAtMs = Date.now();
  const named = await probe.writers(file);
  if (!named?.length && !probe.tellsOwnCodex) return false;
  const writers = new Set(named ?? []);
  const pending = ownRoots(sessionId, terminal, probe);
  const [rows, roots] = await Promise.all([probe.listProcesses(pending, askedAtMs), pending]);
  if (rows === null || roots === undefined) return isUnknown;
  // Its terminal can go on with a pane that the user has beside it, and must not take what others begin.
  if (rows === "ended") return true;
  if (named === null) return isUnknown;
  const isEarlier = (row: RunningProcess): boolean => (row.startedMs ?? 0) <= askedAtMs;
  const writing = rows.filter((row) => writers.has(row.pid) && isEarlier(row));
  const own = processTrees(roots, childrenByParent(rows));
  // Windows does not tell a writer from a reader, so beside another's the session's own can be the reader.
  const isOwnAlone = writers.size > 0 && writing.filter((row) => own.has(row.pid)).length === writers.size;
  if (isOwnAlone) return false;
  if (writing.some((row) => own.has(row.pid) || maybeSharedServer(row.command))) return isUnknown;
  // One that has gone since, or before the question, may have been the session's own: not when that runs all along, for codex
  // keeps its rollout open.
  const isEachKnown = writers.size > 0 && writing.length === writers.size;
  return isEachKnown || rows.some((row) => row.isOwnCodex === true && isEarlier(row)) || isUnknown;
}
