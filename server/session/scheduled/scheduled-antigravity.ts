// What a scheduled antigravity run needs before its worker starts, or why it must not start (#4026).
//
// The only async part of a scheduled spawn, kept ahead of it so the worker still spawns and registers
// its completion hook in one tick, as claude's and codex's do.
import type { ToolGroup } from "../../../common/toolGroups.js";
import type { HooksFileKind } from "../../agents/antigravity/antigravity-hooks-file.js";
import { antigravityHooksReadiness } from "../../agents/antigravity/antigravity-hooks-ready.js";

export interface ScheduledAntigravityDeps {
  /** The GUI MCP groups the directory registered, as an interactive or background agy spawn reads
   *  them. A lookup that rejects refuses the run; one that reads a config file as missing answers
   *  fewer groups, as it does for those spawns. */
  registeredGroups: (cwd: string) => Promise<readonly ToolGroup[]>;
  hooksFileKind: (cwd: string) => HooksFileKind;
  /** Merge our turn hooks into the directory's hooks file, as every agy spawn does. Quiet on failure. */
  syncHooks: (cwd: string) => void;
  /** The hooks file as agy will read it: `{}` when absent, null when not JSON. */
  readHooks: (cwd: string) => unknown;
  platform: NodeJS.Platform;
}

/** The directory's groups, once its hooks file is known to carry our turn end. Rejects with the
 *  reason otherwise, which the scheduler files as this window's failed run. */
export async function prepareScheduledAntigravity(cwd: string, deps: ScheduledAntigravityDeps): Promise<readonly ToolGroup[]> {
  const mcpGroups = await deps.registeredGroups(cwd);
  if (deps.hooksFileKind(cwd) === "other") throw new Error(`antigravity run refused in ${cwd}: the hooks file is not a regular file`);
  if (deps.platform !== "win32") deps.syncHooks(cwd);
  const readiness = antigravityHooksReadiness(deps.readHooks(cwd), deps.platform);
  if (!readiness.ok) throw new Error(`antigravity run refused in ${cwd}: ${readiness.reason}`);
  return mcpGroups;
}
