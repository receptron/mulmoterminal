// Registering the turn hooks (antigravity-hook.ts) where agy reads them: `.agents/hooks.json`, beside
// the skills and MCP configs this server already writes there. A map of NAMED hooks, so ours is one
// key (`mulmoterminal`) and the user's own keys are never touched.
//
// The file is shared by every session in the directory and may be the user's, so it is merged, not
// owned. It names no port and no session — both come from the agy process's environment — which is
// why it is never removed: outside a MulmoTerminal session the command posts nothing.
//
// One malformed entry makes agy drop the WHOLE file, so ours must stay in the measured shape: an
// event without a matcher (`PreInvocation`, `Stop`) takes its handlers directly. Wrapped in
// `{"hooks":[…]}` like `PreToolUse`'s, agy logs `command hook must specify 'command'` and runs no
// hook from the file at all — the user's included.
import { lstatSync } from "node:fs";
import path from "node:path";
import { hasErrnoCode } from "../../errors.js";
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../common/isRecord.js";
import { symlinkFreeWriteTarget } from "../../infra/fs/symlink-guard.js";
import { readAntigravityConfig, writeAntigravityConfig } from "./antigravity-config-file.js";
import { ANTIGRAVITY_HOOK_EVENTS, antigravityHookCommand, antigravityHookCommandWithoutProcess } from "./antigravity-hook.js";

const CUSTOMIZATION_DIR = ".agents";

export const ANTIGRAVITY_HOOK_NAME = "mulmoterminal";

const HOOK_TIMEOUT_S = 10;

export const antigravityHooksFile = (cwd: string): string => path.join(cwd, CUSTOMIZATION_DIR, "hooks.json");

interface HookHandler {
  type: "command";
  command: string;
  timeout: number;
}

function hookOf(commandOf: typeof antigravityHookCommand): Record<string, unknown> {
  const handlers = ANTIGRAVITY_HOOK_EVENTS.map((event): [string, HookHandler[]] => [
    event,
    [{ type: "command", command: commandOf(event), timeout: HOOK_TIMEOUT_S }],
  ]);
  return { enabled: true, ...Object.fromEntries(handlers) };
}

export const ourAntigravityHook = (): Record<string, unknown> => hookOf(antigravityHookCommand);

/** Whether an entry reports our turns: the one written now, or the one that a folder which cannot be written still has. */
export const isWorkingAntigravityHook = (entry: unknown): boolean =>
  [antigravityHookCommand, antigravityHookCommandWithoutProcess].some((commandOf) => isDeepStrictEqual(entry, hookOf(commandOf)));

/** The merged file, or null for "do not write": not a JSON object (not ours to rewrite), or ours is
 *  already current (rewriting anyway would churn the file on every spawn). */
export function mergeAntigravityHooks(existing: unknown): Record<string, unknown> | null {
  if (!isRecord(existing)) return null;
  const ours = ourAntigravityHook();
  if (isDeepStrictEqual(existing[ANTIGRAVITY_HOOK_NAME], ours)) return null;
  return { ...existing, [ANTIGRAVITY_HOOK_NAME]: ours };
}

/** What sits at the hooks file's path, without following a link: a FIFO there would block a read of
 *  it, and a link is a file this writer refuses to write through. */
export type HooksFileKind = "absent" | "regular" | "other";

export function antigravityHooksFileKind(cwd: string): HooksFileKind {
  try {
    return lstatSync(antigravityHooksFile(cwd)).isFile() ? "regular" : "other";
  } catch (err) {
    return hasErrnoCode(err) && (err.code === "ENOENT" || err.code === "ENOTDIR") ? "absent" : "other";
  }
}

const EXCLUDE_ENTRY = `${CUSTOMIZATION_DIR}/hooks.json`;

/** Register the turn hooks for this directory's agy sessions. Idempotent, and quiet on failure: a
 *  read-only project is a reason for the cell to have no status dots, not for it to fail to start. */
export function syncAntigravityHooks(cwd: string): void {
  const file = antigravityHooksFile(cwd);
  // A checkout can commit `.agents` or the file itself as a symlink to a file of the user's own,
  // and every fs call below follows links (symlink-guard.ts).
  if (!symlinkFreeWriteTarget(file)) return;
  const merged = mergeAntigravityHooks(readAntigravityConfig(file));
  if (merged !== null) writeAntigravityConfig(cwd, file, merged, EXCLUDE_ENTRY);
}
