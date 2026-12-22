// What a terminal connection and the server say to each other about a session the server closed (#4216).

/** Query parameter, `1`: the cell goes on with a session it already had. */
export const CONTINUES_PARAM = "continues";

/** Query parameter: the user opens the session now, closed or not. Its value names that opening, the same on every retry,
 *  so that a retry does not undo a close that came after it. An older page sends neither parameter. */
export const OPENING_PARAM = "opening";

/** Frame type: the server closed this session, so it is not started again for this cell. */
export const SESSION_CLOSED_FRAME = "closed";
