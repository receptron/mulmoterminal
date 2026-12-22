// What a terminal connection and the server say to each other about a session the server closed (#4216).

/** Query parameter: how long ago the cell began to hold the session, in milliseconds. An elapsed time and not an
 *  instant, because the browser's clock and the server's need not agree. */
export const HELD_MS_PARAM = "heldMs";

/** Frame type: the server closed this session after the cell began to hold it, so it is not resumed. */
export const SESSION_CLOSED_FRAME = "closed";
