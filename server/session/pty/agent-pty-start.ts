// The one step every agent spawner ends on: start the program in a pty, log the start line, and
// register the entry. What differs per agent — the program, its argv, its environment, the note on
// the start line — is decided by the spawner and handed in; nothing here chooses any of it.
import type { WebSocket } from "ws";
import { isTerminalAgent, type SessionAgent } from "../../../common/sessionAgent.js";
import { ptySpawn, ptyWouldReattach, SpawnRefusedError, type PtySpawnEnv } from "./pty-spawn.js";
import { ptyStartLine } from "./pty-exit-log.js";
import { registerPty } from "./pty-register.js";
import { endDialogsOfOldProcess } from "../activity/dialog-record.js";
import { noteAgentStarted, noteStillAsking, settleAttached } from "../agent-startup.js";
import { SESSION_AGENT_ENV } from "../../infra/process/tmux-pane-exit.js";
import { STARTUP_MARK_ENV, tmuxIsPsmux } from "../../infra/process/tmux.js";
import { heldSessions, isAtWorkOnHost } from "../agents-at-work.js";
import { notBesideReason, noteStarted, requireStillAlone } from "../alone-in-dir.js";
import type { PtyEntry } from "../types.js";

const SESSION_ID_ENV = "MULMOTERMINAL_SESSION_ID";

export interface AgentPtyStart {
  sessionId: string;
  ws: WebSocket | null;
  cwd: string;
  /** Recorded on the entry and named in the start line — the agent, whatever program runs it. */
  agent: SessionAgent;
  /** The program the pty runs, and its whole argv. */
  file: string;
  args: string[];
  spawnEnv: PtySpawnEnv;
  /** Trailing text on the start line: which conversation was resumed, which custom agent ran it. */
  note: string | null;
  /** It may ask something before it reports anything, though nothing says so but the directory. */
  asksFirst?: boolean | undefined;
}

/** `spawnedAtMs` comes back because the caller wires the relay (and may have its own work to do
 *  first); `reattached` because codex picks how to tail its rollout from it. */
export interface StartedAgentPty {
  entry: PtyEntry;
  spawnedAtMs: number;
  /** tmux attached to an agent that was already running rather than starting a new one. */
  reattached: boolean;
}

/** Every agent is started under the exit recorder (#3272), and its session names the agent, since
 *  its pane's running command is now the recorder's shell. A session whose agent may show a screen
 *  before its first hook is created with the mark that it has posted none yet (session/agent-startup.ts). Every agent cell knows
 *  its own session, so `mulmoterminal app` run from it reaches its Canvas whatever the agent; a
 *  spawner's own value wins. */
const recordingSpawnEnv = (spawnEnv: PtySpawnEnv, agent: SessionAgent, sessionId: string, awaitsHook: boolean): PtySpawnEnv => ({
  ...spawnEnv,
  env: {
    [SESSION_ID_ENV]: sessionId,
    ...spawnEnv.env,
    [SESSION_AGENT_ENV]: agent,
    ...(awaitsHook ? { [STARTUP_MARK_ENV]: "1" } : {}),
  },
  recordExit: true,
});

// psmux does not say whether an Antigravity session carries it, and its hooks do not run on Windows: held there, it would stay so.
const mayCarryMark = (agent: SessionAgent): boolean => agent === "claude" || (agent === "antigravity" && !tmuxIsPsmux());

/** Ask an attached session for its mark at the client's first output: only then is the client on a
 *  session, and on the one it will stay on. */
function settleOnFirstOutput(sessionId: string, term: PtyEntry["term"]): void {
  const first = term.onData(() => {
    first.dispose();
    void settleAttached(sessionId);
  });
}

// A session that goes before tmux has connected to it is created anew, with this in place of the agent: it ends at once.
const NO_PROGRAM = { file: process.execPath, args: ["-e", ""] };

/** Start the pty and register it. A caller that wrote session files first calls this inside its
 *  `withSettingsCleanup` (Claude: `withOwnFiles`), so a spawn that throws takes those files with it. */
export function startAgentPty(start: AgentPtyStart): StartedAgentPty {
  const { sessionId, ws, cwd, agent, file, args, spawnEnv, note, asksFirst = false } = start;
  const awaitsHook = agent === "claude" || asksFirst;
  requireStillAlone(sessionId);
  const beside = notBesideReason(sessionId, cwd);
  const isOnlyToConnect = beside !== null && isTerminalAgent(agent);
  if (isOnlyToConnect && !ptyWouldReattach(sessionId, true)) throw new SpawnRefusedError(beside);
  const program = isOnlyToConnect ? NO_PROGRAM : { file, args };
  // Where tmux failed to say that the session runs, `reattached` is false, and yet its agent is the one that ran before.
  const ranBefore = isAtWorkOnHost(sessionId);
  const { term, tmux, reattached } = ptySpawn(sessionId, program.file, program.args, cwd, true, recordingSpawnEnv(spawnEnv, agent, sessionId, awaitsHook));
  const spawnedAtMs = Date.now();
  console.log(ptyStartLine({ agent, pid: term.pid, cwd, tmux, reattached, sessionId, note }));
  const entry: PtyEntry = { term, ws, buffer: "", cwd, tmux, reattached, active: false, agent, recordsExit: tmux && !tmuxIsPsmux() };
  registerPty(sessionId, entry);
  if (!reattached && !ranBefore) noteStarted(sessionId);
  // It may lose this terminal before anything has looked at its pane.
  if (entry.recordsExit && !reattached) heldSessions.noteRecorded(sessionId);
  noteAgentStarted(sessionId, reattached, reattached ? mayCarryMark(agent) : awaitsHook);
  if (reattached && asksFirst && mayCarryMark(agent)) noteStillAsking(sessionId);
  if (reattached) settleOnFirstOutput(sessionId, term);
  else endDialogsOfOldProcess(sessionId);
  return { entry, spawnedAtMs, reattached };
}
