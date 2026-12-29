// The event of a turn that ended while no server listened, found out later. Its own name rather than a reused "Stop": a Stop is
// announced with a sound, and this end may be hours old.
export const ENDED_WHILE_DOWN_EVENT = "EndedWhileDown";

/** The event of a turn that left tasks running, once nothing of it is waited for and there is nothing to announce (#4386). */
export const LEFTOVERS_DROPPED_EVENT = "LeftoversDropped";

/** Whether a session's event says that its turn ended. */
export const isTurnEndEvent = (event: string | null | undefined): boolean => 
  event === "Stop" || event === ENDED_WHILE_DOWN_EVENT || event === LEFTOVERS_DROPPED_EVENT;
