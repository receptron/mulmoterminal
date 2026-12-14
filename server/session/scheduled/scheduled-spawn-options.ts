import type { SpawnClaudeOptions, SpawnClaudePty } from "../spawn/agents/spawn-claude.js";
import type { SpawnCodexPty } from "../spawn/spawners.js";
import type { ScheduledChatAgent } from "../../backends/scheduler/skill-run-message.js";
import { codexRunSeed } from "../../agents/codex/codex-run-seed.js";
import type { TurnEndSource } from "../activity/completion-hooks.js";

export interface ScheduledSpawnRequest {
  cwd?: string | undefined;
  agent?: ScheduledChatAgent | undefined;
}

/** What a scheduled chat is started with: its message as the first prompt, in `cwd` when one is given
 *  (a project's skill) and otherwise where claude cells start. */
export function scheduledSpawnOptions(message: string, options?: ScheduledSpawnRequest): SpawnClaudeOptions {
  return { initialPrompt: message, ...(options?.cwd === undefined ? {} : { cwd: options.cwd }) };
}

/** Where the agent a scheduled chat runs reports its turn's end from: codex only through its rollout. */
export function scheduledTurnEndSource(options?: ScheduledSpawnRequest): TurnEndSource {
  return options?.agent === "codex" ? "codex-rollout" : "stop-hook";
}

/** Start a scheduled chat's agent, claude unless codex is asked for. codex carries the whole GUI MCP,
 *  as a seeded background chat does: it has no cell either. `defaultCwd` is where claude cells start. */
export function spawnScheduledAgent(
  sessionId: string,
  message: string,
  options: ScheduledSpawnRequest | undefined,
  spawners: { spawnClaudePty: SpawnClaudePty; spawnCodexPty: SpawnCodexPty; defaultCwd: string },
): void {
  if (options?.agent !== "codex") {
    spawners.spawnClaudePty(sessionId, null, null, scheduledSpawnOptions(message, options));
    return;
  }
  // It is attributed only a rollout that starts with this seed, so its pushes and its result are its own.
  const seed = codexRunSeed(message, sessionId);
  // Nobody is there to answer an approval dialog, so codex is told never to ask: what the sandbox
  // refuses fails the command, as for an issue session, instead of stalling the run until cleanup.
  spawners.spawnCodexPty(sessionId, null, null, options.cwd ?? spawners.defaultCwd, true, { initialPrompt: seed, attributeBySeed: true, neverAsk: true });
}
