import type { SpawnClaudeOptions } from "../spawn/agents/spawn-claude.js";

/** What a scheduled chat is started with: its message as the first prompt, in `cwd` when one is given
 *  (a project's skill) and otherwise where claude cells start. */
export function scheduledSpawnOptions(message: string, options?: { cwd?: string | undefined }): SpawnClaudeOptions {
  return { initialPrompt: message, ...(options?.cwd === undefined ? {} : { cwd: options.cwd }) };
}
