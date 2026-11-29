// Whether a session's newest hook event says its input box is free: the turn finished (Stop), or
// Claude Code's idle nudge came after it. The nudge replaces Stop as the newest event about a minute
// into the idle, and means the same thing — no turn, no dialog — so reading only Stop turned the
// chat's box clear off for any session left idle that long.
import { IDLE_PROMPT_EVENT } from "./activity/activity-hook.js";

const BOX_FREE_EVENTS: ReadonlySet<string> = new Set(["Stop", IDLE_PROMPT_EVENT]);

export const inputBoxFreeAfter = (newestHookEvent: string | undefined): boolean => newestHookEvent !== undefined && BOX_FREE_EVENTS.has(newestHookEvent);
