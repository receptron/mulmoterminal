// What setting a session's working/waiting flag should DO, separated from doing it.
//
// setWorking and setWaiting were the same twelve lines with one word changed — jscpd flagged
// the duplication, and the duplication hid the one real difference: which edge re-arms the
// reap. A session that stops WORKING might have stopped to ask the user something, so it must
// not be killed before they answer; one that starts has to be taken off the timer armed while it
// was idle; a session that starts WAITING has just escalated from the short idle grace to the long one.
//
// This decides; the caller applies. `changed` is null when the flag's value did not actually
// move — every hook calls these, and publishing an unchanged row would flood the socket.
import type { Activity } from "../types.js";
import { nextActivity, nextBackgroundActivity, nextDialogActivity } from "./activity-transition.js";

export type ActivityFlag = "working" | "waiting";

export interface FlagEffect {
  // The activity record to store and publish. Null means nothing changed — do nothing.
  next: Activity | null;
  // Whether the detached-reap should be re-armed for this session after publishing.
  rearmReap: boolean;
}

// working: re-arm on both edges. A turn that starts cancels an idle timer armed before it, which would kill it.
// waiting: re-arm when it goes TRUE (needing the user escalates to the long grace).
export function flagEffect(prev: Activity | undefined, flag: ActivityFlag, value: boolean, event: string | undefined, now: number): FlagEffect {
  const next = nextActivity(prev, flag === "working" ? { working: value } : { waiting: value }, event, now);
  if (!next) return { next: null, rearmReap: false };
  const rearmReap = flag === "working" || value;
  return { next, rearmReap };
}

// background: re-arm on every change. Work starting must cancel an idle timer armed before it (the
// reap would kill the build), and work ending must arm one even when no working edge follows.
export function backgroundEffect(prev: Activity | undefined, count: number, event: string | undefined, now: number, unawaited = 0): FlagEffect {
  const next = nextBackgroundActivity(prev, count, event, now, unawaited);
  return { next, rearmReap: next !== null };
}

// A dialog opening: `waiting` is true afterwards, the long grace's edge, so a write re-arms.
export function dialogEffect(prev: Activity | undefined, now: number): FlagEffect {
  const next = nextDialogActivity(prev, now);
  return { next, rearmReap: next !== null };
}
