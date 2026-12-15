// What a scheduled antigravity run needs before its worker starts, or why it must not start, and how
// its recorder tells the run's own turn end from another's (#4026).
//
// The only async part of a scheduled spawn, kept ahead of it so the worker still spawns and registers
// its completion hook in one tick, as claude's and codex's do.
import type { ToolGroup } from "../../../common/toolGroups.js";
import type { HooksFileKind } from "../../agents/antigravity/antigravity-hooks-file.js";
import { antigravityHooksReadiness } from "../../agents/antigravity/antigravity-hooks-ready.js";
import { isAntigravityConversationId } from "../../agents/antigravity/antigravity-session.js";
import type { OwnsTurn } from "../activity/completion-hooks.js";
import { startsWithSeed } from "./scheduled-run-seed.js";

// The scheduler waits for a dispatch and skips its ticks while one is pending, so a lookup that never
// settles (a FIFO named .mcp.json) would stop every scheduled task, not just this one.
export const GROUPS_LOOKUP_TIMEOUT_MS = 30_000;

export interface ScheduledAntigravityDeps {
  /** The GUI MCP groups the directory registered, as an interactive or background agy spawn reads
   *  them. A lookup that rejects, or outlasts its timeout, refuses the run; one that reads a config
   *  file as missing answers fewer groups, as it does for those spawns. */
  registeredGroups: (cwd: string) => Promise<readonly ToolGroup[]>;
  /** The directory still exists: writing the hooks file would otherwise recreate a deleted project. */
  isDirectory: (cwd: string) => boolean;
  /** agy starts a turn there without asking whether to trust it, which nobody would answer. */
  isTrusted: (cwd: string) => boolean;
  hooksFileKind: (cwd: string) => HooksFileKind;
  /** Merge our turn hooks into the directory's hooks file, as every agy spawn does. Quiet on failure. */
  syncHooks: (cwd: string) => void;
  /** The hooks file as agy will read it: `{}` when absent, null when not JSON. */
  readHooks: (cwd: string) => unknown;
  platform: NodeJS.Platform;
  timeoutMs?: number | undefined;
  /** The first prompt of one of agy's conversations, or null when it cannot be read. */
  firstPromptOf: (conversationId: string) => Promise<string | null>;
}

const refused = (cwd: string, reason: string): Error => new Error(`antigravity run refused in ${cwd}: ${reason}`);

async function lookupGroups(cwd: string, deps: ScheduledAntigravityDeps): Promise<readonly ToolGroup[]> {
  const timeoutMs = deps.timeoutMs ?? GROUPS_LOOKUP_TIMEOUT_MS;
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(refused(cwd, `its MCP groups were not read within ${timeoutMs} ms`)), timeoutMs);
  });
  try {
    return await Promise.race([deps.registeredGroups(cwd), timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

/** The directory's groups, once its hooks file is known to carry our turn end. Rejects with the
 *  reason otherwise, which the scheduler files as this window's failed run. */
export async function prepareScheduledAntigravity(cwd: string, deps: ScheduledAntigravityDeps): Promise<readonly ToolGroup[]> {
  const mcpGroups = await lookupGroups(cwd, deps);
  if (!deps.isDirectory(cwd)) throw refused(cwd, "the directory no longer exists");
  if (!deps.isTrusted(cwd)) throw refused(cwd, "agy has not been told to trust this directory; open agy there once and trust it");
  if (deps.hooksFileKind(cwd) === "other") throw refused(cwd, "the hooks file is not a regular file");
  if (deps.platform !== "win32") deps.syncHooks(cwd);
  const readiness = antigravityHooksReadiness(deps.readHooks(cwd), deps.platform);
  if (!readiness.ok) throw refused(cwd, readiness.reason);
  return mcpGroups;
}

/** A Stop is the run's own when the conversation it names began with the run's seed. One that names
 *  no conversation, or whose first prompt cannot be read, is not taken: the teardown files the run. */
export function antigravityRunOwnsTurn(seed: string, firstPromptOf: (conversationId: string) => Promise<string | null>): OwnsTurn {
  return async (origin) => origin !== undefined && isAntigravityConversationId(origin) && startsWithSeed(seed, await firstPromptOf(origin));
}
