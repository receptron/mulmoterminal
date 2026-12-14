import type { SpawnClaudeOptions, SpawnClaudePty } from "../spawn/agents/spawn-claude.js";
import type { SpawnCodexPty } from "../spawn/spawners.js";
import type { ScheduledChatAgent } from "../../backends/scheduler/skill-run-message.js";
import { codexRunSeed, expectCodexFirstPrompt } from "../activity/codex-run-ownership.js";

export interface ScheduledSpawnRequest {
  cwd?: string | undefined;
  agent?: ScheduledChatAgent | undefined;
}

/** What a scheduled chat is started with: its message as the first prompt, in `cwd` when one is given
 *  (a project's skill) and otherwise where claude cells start. */
export function scheduledSpawnOptions(message: string, options?: ScheduledSpawnRequest): SpawnClaudeOptions {
  return { initialPrompt: message, ...(options?.cwd === undefined ? {} : { cwd: options.cwd }) };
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
  const seed = codexRunSeed(message, sessionId);
  spawners.spawnCodexPty(sessionId, null, null, options.cwd ?? spawners.defaultCwd, true, { initialPrompt: seed });
  // After the spawn, like the completion hook: a launch that threw has nothing to report on.
  expectCodexFirstPrompt(sessionId, seed);
}
