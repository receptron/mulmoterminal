// The one step every agent spawner ends on: start the program in a pty, log the start line, and
// register the entry. What differs per agent — the program, its argv, its environment, the note on
// the start line — is decided by the spawner and handed in; nothing here chooses any of it.
import type { WebSocket } from "ws";
import type { SessionAgent } from "../../../common/sessionAgent.js";
import { ptySpawn, type PtySpawnEnv } from "./pty-spawn.js";
import { ptyStartLine } from "./pty-exit-log.js";
import { registerPty } from "./pty-register.js";
import { noteAgentStarted } from "../agent-startup.js";
import { SESSION_AGENT_ENV } from "../../infra/process/tmux-pane-exit.js";
import { tmuxIsPsmux } from "../../infra/process/tmux.js";
import type { PtyEntry } from "../types.js";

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
 *  its pane's running command is now the recorder's shell. */
const recordingSpawnEnv = (spawnEnv: PtySpawnEnv, agent: SessionAgent): PtySpawnEnv => ({
  ...spawnEnv,
  env: { ...spawnEnv.env, [SESSION_AGENT_ENV]: agent },
  recordExit: true,
});

/** Start the pty and register it. A caller that wrote session files first calls this inside its
 *  `withSettingsCleanup`, so a spawn that throws takes those files with it. */
export function startAgentPty(start: AgentPtyStart): StartedAgentPty {
  const { sessionId, ws, cwd, agent, file, args, spawnEnv, note } = start;
  const { term, tmux, reattached } = ptySpawn(sessionId, file, args, cwd, true, recordingSpawnEnv(spawnEnv, agent));
  const spawnedAtMs = Date.now();
  console.log(ptyStartLine({ agent, pid: term.pid, cwd, tmux, reattached, sessionId, note }));
  const entry: PtyEntry = { term, ws, buffer: "", cwd, tmux, reattached, active: false, agent, recordsExit: tmux && !tmuxIsPsmux() };
  registerPty(sessionId, entry);
  noteAgentStarted(sessionId, agent, reattached);
  return { entry, spawnedAtMs, reattached };
}
