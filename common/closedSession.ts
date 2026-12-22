// What a terminal connection and the server say to each other about a session the server closed (#4216).

/** Query parameter, `1`: the cell goes on with a session it already had. Left out by one the user opens now, and by an
 *  older page: those start the session again even when it was closed. */
export const CONTINUES_PARAM = "continues";

/** Frame type: the server closed this session, so it is not started again for this cell. */
export const SESSION_CLOSED_FRAME = "closed";
