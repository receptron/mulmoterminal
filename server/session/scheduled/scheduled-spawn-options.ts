import type { SpawnClaudeOptions, SpawnClaudePty } from "../spawn/agents/spawn-claude.js";
import type { SpawnAntigravityPty, SpawnCodexPty } from "../spawn/spawners.js";
import type { ToolGroup } from "../../../common/toolGroups.js";
import type { ScheduledChatAgent } from "../../backends/scheduler/skill-run-message.js";
import { SEED_ARGV_MAX_BYTES } from "../session-settings.js";
import { scheduledRunSeed } from "./scheduled-run-seed.js";
import type { TurnEndSource } from "../activity/completion-hooks.js";

export interface ScheduledSpawnRequest {
  cwd?: string | undefined;
  agent?: ScheduledChatAgent | undefined;
  /** antigravity only: the directory's groups, from prepareScheduledAntigravity. */
  mcpGroups?: readonly ToolGroup[] | undefined;
}

export interface ScheduledSpawners {
  spawnClaudePty: SpawnClaudePty;
  spawnCodexPty: SpawnCodexPty;
  spawnAntigravityPty: SpawnAntigravityPty;
  defaultCwd: string;
}

/** What a scheduled chat is started with: its message as the first prompt, in `cwd` when one is given
 *  (a project's skill) and otherwise where claude cells start. */
export function scheduledSpawnOptions(message: string, options?: ScheduledSpawnRequest): SpawnClaudeOptions {
  return { initialPrompt: message, ...(options?.cwd === undefined ? {} : { cwd: options.cwd }) };
}

/** Where the agent a scheduled chat runs reports its turn's end from: codex only through its rollout,
 *  antigravity only through its own Stop hook, claude through a Stop posted by any agent but those. */
export function scheduledTurnEndSource(options?: ScheduledSpawnRequest): TurnEndSource {
  if (options?.agent === "codex") return "codex-rollout";
  return options?.agent === "antigravity" ? "antigravity-hook" : "stop-hook";
}

/** Start a scheduled chat's agent, claude unless another is asked for. codex carries the whole GUI
 *  MCP, as a seeded background chat does: it has no cell either. `defaultCwd` is where claude cells start. */
export function spawnScheduledAgent(sessionId: string, message: string, options: ScheduledSpawnRequest | undefined, spawners: ScheduledSpawners): void {
  const cwd = options?.cwd ?? spawners.defaultCwd;
  if (options?.agent === "codex") {
    // It is attributed only a rollout that starts with this seed, so its pushes and its result are its own.
    const seed = scheduledRunSeed(message, sessionId);
    // Nobody is there to answer an approval dialog, so codex is told never to ask: what the sandbox
    // refuses fails the command, as for an issue session, instead of stalling the run until cleanup.
    spawners.spawnCodexPty(sessionId, null, null, cwd, true, { initialPrompt: seed, attributeBySeed: true, neverAsk: true });
    return;
  }
  if (options?.agent === "antigravity") {
    // Without the directory's groups the spawn would rewrite agy's shared MCP file with none.
    if (options.mcpGroups === undefined) throw new Error("scheduled antigravity run was not prepared");
    // Its recorder takes only a Stop whose turn answered this seed exactly. A longer one would be sent
    // as a file reference instead (seedPromptArgument), which agy would report in its place.
    const seed = scheduledRunSeed(message, sessionId);
    if (Buffer.byteLength(seed, "utf8") > SEED_ARGV_MAX_BYTES)
      throw new Error(`antigravity run refused in ${cwd}: its first prompt is too long to send as an argument`);
    spawners.spawnAntigravityPty(sessionId, null, null, cwd, { mcpGroups: options.mcpGroups, initialPrompt: seed });
    return;
  }
  spawners.spawnClaudePty(sessionId, null, null, scheduledSpawnOptions(message, options));
}
