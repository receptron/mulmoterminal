// The event of a turn that ended while no server listened, found out later. Its own name rather than a reused "Stop": a Stop is
// announced with a sound, and this end may be hours old.
export const ENDED_WHILE_DOWN_EVENT = "EndedWhileDown";

/** Whether a session's event says that its turn ended. */
export const isTurnEndEvent = (event: string | null | undefined): boolean => event === "Stop" || event === ENDED_WHILE_DOWN_EVENT;
