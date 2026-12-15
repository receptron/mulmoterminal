// Whether agy will report a turn's end through our hook, read from the hooks file it is about to load.
// A scheduled run is recorded only when its turn end arrives, so one started without this would be
// filed as failed whenever it was torn down, however it went (#4026). Pure: the caller reads the file.
//
// agy's full schema is not known, so this checks only what has been measured: our own entry, and the
// one shape agy rejects the WHOLE file for — a matcherless event whose handler has no `command`
// (`command hook must specify 'command'`, #3034). Anything else agy rejects passes here, and that run
// is filed as failed at teardown: a refusal or a late failure, never a false success.
import { isDeepStrictEqual } from "node:util";
import { isRecord } from "../../../common/isRecord.js";
import { ANTIGRAVITY_HOOK_NAME, ourAntigravityHook } from "./antigravity-hooks-file.js";

// The events agy takes handlers for directly, with no matcher (#3034). Wider than the two we install:
// a user's wrapped handler on any of them drops the file.
const MATCHERLESS_EVENTS = ["SessionStart", "PreInvocation", "PostInvocation", "Stop"] as const;

export type AntigravityHooksReadiness = { ok: true } | { ok: false; reason: string };

const hasCommand = (handler: unknown): boolean => isRecord(handler) && typeof handler.command === "string";

/** The first entry agy would reject the file for, by name. */
function rejectedEntryName(file: Record<string, unknown>): string | undefined {
  return Object.keys(file).find((name) => {
    const entry = file[name];
    if (!isRecord(entry)) return false;
    return MATCHERLESS_EVENTS.some((event) => {
      const handlers = entry[event];
      return Array.isArray(handlers) && !handlers.every(hasCommand);
    });
  });
}

/** `parsed` is `readAntigravityConfig`'s answer: null for a file that is not JSON. */
export function antigravityHooksReadiness(parsed: unknown, platform: NodeJS.Platform): AntigravityHooksReadiness {
  if (platform === "win32") return { ok: false, reason: "antigravity turn hooks are not written on Windows" };
  if (!isRecord(parsed)) return { ok: false, reason: "the hooks file is not a JSON object" };
  if (!isDeepStrictEqual(parsed[ANTIGRAVITY_HOOK_NAME], ourAntigravityHook()))
    return { ok: false, reason: `the hooks file has no current "${ANTIGRAVITY_HOOK_NAME}" entry` };
  const rejected = rejectedEntryName(parsed);
  if (rejected !== undefined) return { ok: false, reason: `the hooks file entry "${rejected}" has a handler with no command` };
  return { ok: true };
}
