// Background sessions nobody is waiting for, and what ends them.
//
// Nobody ever presses close on a scheduled session, and one blocked on a permission prompt never
// finishes a turn, so the hook-driven reap can miss it entirely — hence the registry, which bounds
// them by count and age whatever their hooks did (#541).
import { randomUUID } from "node:crypto";
import { createScheduledSessionRegistry, scheduledSessionInUse, scheduledSessionsDir } from "./scheduled-sessions.js";
import { spawnScheduledWorker } from "./scheduled-chat.js";
import { scheduledTurnEndSource, spawnScheduledAgent, type ScheduledSpawnRequest } from "./scheduled-spawn-options.js";
import { antigravityRunOwnsTurn, prepareScheduledAntigravity, type ScheduledAntigravityDeps } from "./scheduled-antigravity.js";
import { scheduledRunSeed } from "./scheduled-run-seed.js";
import { findScheduledRunsWithSessionGone } from "./scheduled-run-ends.js";
import { statSync } from "node:fs";
import { ptys } from "../registry.js";
import type { SpawnClaudePty } from "../spawn/agents/spawn-claude.js";
import type { SpawnAntigravityPty, SpawnCodexPty } from "../spawn/spawners.js";
import { tmuxAttachedClientCount, tmuxHasSession, tmuxHeldSessionIdsAsync } from "../../infra/process/tmux.js";
import { endOrphan } from "../end-orphan.js";
import { CLAUDE_CWD, MULMOTERMINAL_HOME, SESSION_ID_RE } from "../../config/env.js";
import type { ScheduledChatSpawn } from "../../backends/scheduler/scheduled-run.js";
import { registeredGuiMcpGroups } from "../../infra/process/gui-mcp-registration.js";
import { TOOL_GROUPS } from "../../../common/toolGroups.js";
import { antigravityHooksFile, antigravityHooksFileKind, syncAntigravityHooks } from "../../agents/antigravity/antigravity-hooks-file.js";
import { inspectAntigravityConfig } from "../../agents/antigravity/antigravity-config-file.js";
import { symlinkFreeWriteTarget } from "../../infra/fs/symlink-guard.js";
import { antigravityTrusts } from "../../agents/antigravity/antigravity-trust.js";
import { runCompletionHook } from "../activity/completion-hooks.js";
import { messageOf } from "../../errors.js";

// Sweep at startup (catching sessions that outlived a restart — tmux survives one by design) and
// hourly, so the age cap holds even after the schedule is turned off.
const SCHEDULED_SWEEP_INTERVAL_MS = 60 * 60_000;

// The rule lives with heldByAnotherProcess (pure/tested); this only reads the live facts.
const sessionInUse = (id: string): boolean => {
  const entry = ptys.get(id);
  return scheduledSessionInUse({ hasViewer: !!entry?.ws, weHoldAPty: !!entry }, () => tmuxAttachedClientCount(id));
};

export interface ScheduledSessionsDeps {
  reap: (id: string) => void;
  spawnClaudePty: SpawnClaudePty;
  spawnCodexPty: SpawnCodexPty;
  spawnAntigravityPty: SpawnAntigravityPty;
  /** Replaced in specs, so preparing a run reads no real directory. */
  antigravity?: ScheduledAntigravityDeps | undefined;
}

/** File a scheduled run whose session is gone as failed. The hook is one-shot: a run `reap` or a
 *  Stop already filed is left as it is. */
export function endScheduledRun(sessionId: string): void {
  void runCompletionHook(sessionId, { didError: true }, "teardown").catch((err) => console.error(`[completion-hook] ${messageOf(err)}`));
}

/** What preparing a scheduled agy run reads and writes, on this machine. */
export const defaultScheduledAntigravityDeps: ScheduledAntigravityDeps = {
  registeredGroups: (cwd) => registeredGuiMcpGroups(cwd, TOOL_GROUPS),
  isDirectory: (cwd) => statSync(cwd, { throwIfNoEntry: false })?.isDirectory() === true,
  isTrusted: (cwd) => antigravityTrusts(cwd),
  hooksFileKind: antigravityHooksFileKind,
  syncHooks: syncAntigravityHooks,
  // Through a symlinked `.agents` the sync above wrote nothing, and what is there is not ours to read.
  readHooks: (cwd) => (symlinkFreeWriteTarget(antigravityHooksFile(cwd)) ? inspectAntigravityConfig(antigravityHooksFile(cwd)) : null),
  platform: process.platform,
};

export interface ScheduledSessions {
  /** Put a session on the retention. Reached from a request or a feeds refresh, never at boot. */
  register: (sessionId: string) => void;
  /** A user's scheduled task runs as a BACKGROUND WORKER — see scheduled-chat.ts for why, and for
   *  what follows from it (no grid cell, but a failed one still says so).
   *
   *  A failed spawn is left to throw: whichever scheduler dispatched it records the failure and
   *  logs it. Swallowing it here is how a task that never once started looked exactly like a task
   *  that had not come due yet. */
  spawnScheduledChat: ScheduledChatSpawn;
}

/** Builds the registry, sweeps it now, and arms the repeat. */
export function startScheduledSessions(deps: ScheduledSessionsDeps): ScheduledSessions {
  // The runs this server started that have no outcome yet. Process-local, like their recorders.
  const awaitingOutcome = new Set<string>();
  const fileRunsWhoseSessionsEnded = async (): Promise<void> => {
    const gone = await findScheduledRunsWithSessionGone(awaitingOutcome, (id) => ptys.has(id), tmuxHeldSessionIdsAsync);
    gone.forEach((id) => {
      awaitingOutcome.delete(id);
      endScheduledRun(id);
    });
  };
  const scheduledSessions = createScheduledSessionRegistry({
    dir: scheduledSessionsDir(CLAUDE_CWD, MULMOTERMINAL_HOME),
    isValidId: (id) => SESSION_ID_RE.test(id),
    isInUse: sessionInUse,
    reapSession: deps.reap,
    hasTmux: tmuxHasSession,
    killTmux: endOrphan,
    afterSweep: () => fileRunsWhoseSessionsEnded(),
  });
  void scheduledSessions.sweep();
  setInterval(() => void scheduledSessions.sweep(), SCHEDULED_SWEEP_INTERVAL_MS).unref();

  const { spawnClaudePty, spawnCodexPty, spawnAntigravityPty } = deps;
  const spawners = { spawnClaudePty, spawnCodexPty, spawnAntigravityPty, defaultCwd: CLAUDE_CWD };
  const antigravity = deps.antigravity ?? defaultScheduledAntigravityDeps;
  const startWorker = (message: string, onComplete: Parameters<ScheduledChatSpawn>[1], options: ScheduledSpawnRequest | undefined): string => {
    const sessionId = randomUUID();
    spawnScheduledWorker(sessionId, {
      spawn: (id) => spawnScheduledAgent(id, message, options, spawners),
      retain: (id) => scheduledSessions.register(id),
      onComplete: async (outcome, id) => {
        awaitingOutcome.delete(id);
        await onComplete?.(outcome, id);
      },
      turnEndSource: scheduledTurnEndSource(options),
      ownsTurn: options?.agent === "antigravity" ? antigravityRunOwnsTurn(scheduledRunSeed(message, sessionId)) : undefined,
    });
    awaitingOutcome.add(sessionId);
    return sessionId;
  };

  return {
    register: (sessionId) => scheduledSessions.register(sessionId),
    spawnScheduledChat: (message, onComplete, options) => {
      if (options?.agent !== "antigravity") return startWorker(message, onComplete, options);
      const cwd = options.cwd ?? CLAUDE_CWD;
      return prepareScheduledAntigravity(cwd, antigravity).then((mcpGroups) => startWorker(message, onComplete, { ...options, cwd, mcpGroups }));
    },
  };
}
