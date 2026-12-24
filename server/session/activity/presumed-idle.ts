// A session that only the agent's own record of an ended turn calls idle (finished-while-down.ts). That is enough to show it so,
// and not enough to end it or to press a Ctrl-C in it: its next turn may have come from a terminal this server does not see.
// On the activity record, so that a restart keeps it. A turn this server hears of ends it, by its start or by its end
// (nextActivity). A new process does not: that one was started is not known for sure (tmux may not have answered in time).
import { activity } from "../registry.js";

export const isPresumedIdle = (sessionId: string): boolean => activity.get(sessionId)?.presumedIdle === true;

/** Persisted with the change of flag that follows it. */
export function notePresumedIdle(sessionId: string): void {
  activity.set(sessionId, { ...activity.get(sessionId), presumedIdle: true });
}
